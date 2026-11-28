from __future__ import annotations

import sys
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
from fastapi.testclient import TestClient

SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.main import app  # noqa: E402


def test_health_and_catalog_endpoints():
    with TestClient(app) as client:
        health = client.get("/api/v1/health")
        assert health.status_code == 200
        health_body = health.json()
        assert health_body["status"] == "ok"
        assert health_body["service"] == "catalog-service"
        assert health_body["dataSource"] in {
            "postgresql_read_only+local_json",
            "local_json_only",
        }
        assert health_body["totalProducts"] >= 14

        produtos = client.get("/api/v1/produtos?limit=100")
        assert produtos.status_code == 200
        dados = produtos.json()["dados"]
        assert any(item["id"] == "p01" for item in dados)

        filtrados = client.get("/api/v1/produtos?technique=Xilogravura&hub=Bezerros")
        assert filtrados.status_code == 200
        assert all(
            item["technique"] == "Xilogravura" and item["hub"] == "Bezerros"
            for item in filtrados.json()["dados"]
        )

        detalhe = client.get("/api/v1/produtos/p01")
        assert detalhe.status_code == 200
        assert detalhe.json()["id"] == "p01"

        ausente = client.get("/api/v1/produtos/nao-existe")
        assert ausente.status_code == 404
        assert "erro" in ausente.json()

        cestas = client.get("/api/v1/cestas")
        assert cestas.status_code == 200
        assert len(cestas.json()["cestas"]) >= 10

        artesaos = client.get("/api/v1/artesaos?limit=100")
        assert artesaos.status_code == 200
        assert len(artesaos.json()["dados"]) >= 5


def test_recommendations_gateway_calls_http_and_never_silently_fallbacks():
    with TestClient(app) as client:
        mock_response = httpx.Response(
            200,
            json={
                "produto_na_pagina": {
                    "product_id": "p01",
                    "nome": "Boneco de barro Vitalino (réplica)",
                    "tecnica": "Cerâmica Figurativa",
                    "polo": "Alto do Moura",
                },
                "items": [
                    {
                        "rank": 1,
                        "product_id": "p02",
                        "nome": "Cena de forró em barro",
                        "artesao": "Mestre Severino",
                        "tecnica": "Cerâmica Figurativa",
                        "polo": "Alto do Moura",
                        "preco": 260.0,
                        "score": 0.91,
                        "similaridade": 0.85,
                        "coocorrencia": 1.0,
                        "motivos": ["mesma_tecnica", "mesmo_polo", "comprados_juntos"],
                    }
                ],
                "estrategia": "cosseno_conteudo+coocorrencia",
                "metrics": {
                    "mode": "parallel",
                    "workers": 2,
                    "compute_ms": 1.25,
                    "catalog_fetch_ms": 2.4,
                    "total_ms": 3.65,
                    "catalog_size": 14,
                    "processed_targets": 1,
                    "data_source": "local_json_only",
                    "is_synthetic": False,
                },
            },
        )
        app.state.http_client.post = AsyncMock(return_value=mock_response)

        ok_resp = client.get("/api/v1/produtos/p01/recomendacoes?limit=4&mode=parallel&workers=2")
        assert ok_resp.status_code == 200
        body = ok_resp.json()
        assert body["items"][0]["id"] == "p02"
        assert body["items"][0]["imageUrl"] == "/media/produtos/p02.webp"
        assert "ilustrativa" in body["items"][0]["imageAlt"].lower()
        assert "ia" in body["items"][0]["imageAlt"].lower()
        assert body["metrics"]["mode"] == "parallel"
        assert body["metrics"]["workers"] == 2

        # Se o serviço de recomendações cair, deve retornar erro HTTP 503 explícito (sem fallback local)
        app.state.http_client.post = AsyncMock(
            side_effect=httpx.ConnectError("connection refused")
        )
        err_resp = client.get("/api/v1/produtos/p01/recomendacoes?mode=parallel")
        assert err_resp.status_code == 503
        assert "erro" in err_resp.json()

def test_lab_forwards_identical_batch_parameters_and_reports_outage():
    with TestClient(app) as client:
        batch = {"input_digest": "input", "result_digest": "result", "metrics": {"processed_targets": 500}}
        app.state.http_client.post = AsyncMock(return_value=httpx.Response(
            200, json=batch, request=httpx.Request("POST", "http://recommendation/recommendations/batch")
        ))
        for mode, workers in [("sequential", 1), ("parallel", 4)]:
            resp = client.post("/api/v1/laboratorio/amostra", params={"mode": mode, "workers": workers, "size": 500})
            assert resp.status_code == 200
            assert resp.json()["input_digest"] == batch["input_digest"]
            assert resp.json()["gateway_ms"] >= 0
            call = app.state.http_client.post.await_args
            assert call.args[0].endswith("/recommendations/batch")
            assert call.kwargs["json"] == {"synthetic_size": 500, "limit": 4, "mode": mode, "workers": workers}
        assert client.post("/api/v1/laboratorio/amostra?mode=parallel&workers=3").status_code == 422
        app.state.http_client.post = AsyncMock(side_effect=httpx.ConnectError("offline"))
        assert client.post("/api/v1/laboratorio/amostra?mode=parallel&workers=4").status_code == 503


def test_product_media_mapping_and_fallbacks():
    from app.repository import (
        DB_PRODUCT_ILLUSTRATIONS,
        DEFAULT_PRODUCT_ALT,
        DEFAULT_PRODUCT_IMAGE,
        _resolve_product_media,
        catalog_repository,
    )

    with TestClient(app) as client:
        produtos = client.get("/api/v1/produtos?limit=100").json()["dados"]
        locais = {item["id"]: item for item in produtos if item["id"].startswith("p")}
        assert len(locais) == 14
        for pid, item in locais.items():
            assert item["imageUrl"] == f"/media/produtos/{pid}.webp"
            assert "ilustrativa" in item["imageAlt"].lower()
            assert "ia" in item["imageAlt"].lower()

    # Fallback genérico quando não há foto real nem ilustração local
    mapped_without_image = catalog_repository._map_local_product(
        {
            "id": "p99",
            "nome": "Peça teste sem foto",
            "artesao": "Mestre Teste",
            "tecnica": "ceramica",
            "polo": "Caruaru",
            "preco": 100.0,
            "estoque": 1,
        }
    )
    assert mapped_without_image.imageUrl == DEFAULT_PRODUCT_IMAGE
    assert mapped_without_image.imageAlt == DEFAULT_PRODUCT_ALT

    # Peça do banco com upload legado descartado cai na ilustração mapeada
    db_id = "db77e5e7-504e-4540-8a25-1d7a1d41c14e"
    img, alt, gallery = _resolve_product_media(
        "Boneco de Barro",
        candidate_urls=["http://localhost:3001/uploads/fotos-pecas/legado.webp"],
        local_illustration=DB_PRODUCT_ILLUSTRATIONS.get(db_id),
    )
    assert img == "/media/produtos/boneco-de-barro-db.webp"
    assert "ilustrativa" in alt.lower()
    assert "ia" in alt.lower()
    assert gallery is None

    # Peça do banco com foto externa válida preserva a galeria autêntica
    auth_img, auth_alt, auth_gallery = _resolve_product_media(
        "Boneco de Barro",
        candidate_urls=["https://cdn.origem.pe.gov.br/pecas/foto1.webp"],
        local_illustration=DB_PRODUCT_ILLUSTRATIONS.get(db_id),
    )
    assert auth_img == "https://cdn.origem.pe.gov.br/pecas/foto1.webp"
    assert auth_alt == "Boneco de Barro"
    assert auth_gallery == ["https://cdn.origem.pe.gov.br/pecas/foto1.webp"]


def test_artisan_media_mapping_and_fallbacks():
    from app.repository import (
        DEFAULT_ARTISAN_ALT,
        DEFAULT_ARTISAN_COVER,
        DEFAULT_ARTISAN_PHOTO,
        _resolve_artisan_photo,
        catalog_repository,
    )
    from app.schemas import ArtesaoPublico, ProdutoPublico

    expected_photos = {
        "art-mestre-severino": "/media/artesaos/ceramica-alto-do-moura.webp",
        "art-dona-lourdes": "/media/artesaos/ceramica-alto-do-moura.webp",
        "art-mestre-ze-do-carmo": "/media/artesaos/ceramica-tracunhaem.webp",
        "art-seu-expedito": "/media/artesaos/couro-alto-do-moura.webp",
        "art-j-borges-atelie": "/media/artesaos/xilogravura-bezerros.webp",
        "art-atelie-bezerros": "/media/artesaos/xilogravura-bezerros.webp",
        "art-lula-vassoureiro": "/media/artesaos/papel-mache-bezerros.webp",
        "art-rendeiras-de-pocao": "/media/artesaos/renda-renascenca-pesqueira.webp",
        "art-dona-socorro": "/media/artesaos/renda-renascenca-pesqueira.webp",
        "art-bordadeiras-de-passira": "/media/artesaos/bordado-passira.webp",
    }

    with TestClient(app) as client:
        artesaos = client.get("/api/v1/artesaos?limit=100").json()["dados"]
        locais = {item["id"]: item for item in artesaos if item["id"].startswith("art-")}
        assert len(locais) == 10
        for aid, expected_url in expected_photos.items():
            item = locais[aid]
            assert item["photoUrl"] == expected_url
            assert "ilustrativa" in item["photoAlt"].lower()
            assert "ia" in item["photoAlt"].lower()
            assert item["coverUrl"] == DEFAULT_ARTISAN_COVER

    # Fallback genérico quando não há foto real nem ofício mapeado
    fallback_url, fallback_alt = _resolve_artisan_photo(
        "Artesão Novo", None, None, "Técnica Desconhecida", "Recife"
    )
    assert fallback_url == DEFAULT_ARTISAN_PHOTO
    assert fallback_alt == DEFAULT_ARTISAN_ALT

    # Preserva foto externa real quando cadastrada
    real_url, real_alt = _resolve_artisan_photo(
        "Mestre Severino",
        "https://cdn.origem.pe.gov.br/artesaos/severino.webp",
        "Retrato do Mestre Severino",
        "Cerâmica Figurativa",
        "Alto do Moura",
    )
    assert real_url == "https://cdn.origem.pe.gov.br/artesaos/severino.webp"
    assert real_alt == "Retrato do Mestre Severino"

    # Artesão do banco sem foto e sem tecnica_principal herda técnica da peça vinculada
    db_artisan = ArtesaoPublico(
        id="d8e55f59-9959-4f63-9bba-67f2e57f5128",
        name="Vinicius Gabriel",
        hub="Caruaru",
        technique="",
        bio="Teste",
        since=None,
        photoUrl=DEFAULT_ARTISAN_PHOTO,
        photoAlt=DEFAULT_ARTISAN_ALT,
        coverUrl=DEFAULT_ARTISAN_COVER,
        coverAlt="Grafismo ilustrativo",
        pieces=[],
    )
    db_piece = ProdutoPublico(
        id="db77e5e7-504e-4540-8a25-1d7a1d41c14e",
        title="Boneco de Barro",
        artisan="Vinicius Gabriel",
        artisanId="d8e55f59-9959-4f63-9bba-67f2e57f5128",
        hub="Caruaru",
        technique="Cerâmica Figurativa",
        price=189.0,
        stock=10,
        active=True,
        imageUrl="/media/produtos/boneco-de-barro-db.webp",
        imageAlt="Boneco de Barro (imagem ilustrativa gerada por IA)",
    )
    merged = catalog_repository._merge_artisans([db_artisan], [], [db_piece])
    assert merged[0].photoUrl == "/media/artesaos/ceramica-alto-do-moura.webp"
    assert "ilustrativa" in merged[0].photoAlt.lower()
    assert merged[0].coverUrl == DEFAULT_ARTISAN_COVER


