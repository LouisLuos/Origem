from __future__ import annotations

import json
import logging
import math
import time
from urllib.parse import urlsplit
import uuid
from dataclasses import dataclass
from typing import Any

import psycopg

from .config import DATA_FILE, POSTGRES_DSN, USE_POSTGRES
from .schemas import ArtesaoPublico, PaginationMeta, ProdutoPublico
from .taxonomy import build_artisan_id, format_technique

logger = logging.getLogger("catalog-service.repository")

SQL_PECAS_PUBLICADAS = """
SELECT
    p.id::text AS id,
    p.atelie_id::text AS atelie_id,
    p.titulo AS titulo,
    p.descricao AS descricao,
    p.tipologia AS tipologia,
    p.preco::float8 AS preco,
    p.quantidade_estoque AS quantidade_estoque,
    p.status::text AS status,
    a.polo_cultural AS polo_cultural,
    art.id::text AS artesao_id,
    u.nome AS artesao_nome,
    COALESCE(
        ARRAY_AGG(fp.url ORDER BY fp.is_principal DESC, fp.ordem ASC)
        FILTER (WHERE fp.url IS NOT NULL),
        ARRAY[]::text[]
    ) AS fotos
FROM pecas p
JOIN atelies a ON a.id = p.atelie_id
JOIN artesaos art ON art.id = a.artesao_id
JOIN usuarios u ON u.id = art.usuario_id
LEFT JOIN fotos_peca fp ON fp.peca_id = p.id
WHERE p.status::text IN ('DISPONIVEL', 'RESERVADA', 'VENDIDA')
GROUP BY
    p.id, p.atelie_id, p.titulo, p.descricao, p.tipologia, p.preco,
    p.quantidade_estoque, p.status, a.polo_cultural, art.id, u.nome, p.criado_em
ORDER BY p.criado_em DESC;
"""

SQL_ARTESAOS_ATIVOS = """
SELECT
    art.id::text AS id,
    u.nome AS nome,
    COALESCE(a.polo_cultural, '') AS polo_cultural,
    COALESCE(a.nome_comercial, u.nome) AS nome_comercial,
    COALESCE(art.tecnica_principal, '') AS tecnica_principal,
    art.biografia_cultural AS biografia_cultural,
    art.ano_inicio AS ano_inicio,
    COALESCE(art.foto_url, '') AS foto_url,
    COALESCE(art.foto_alt, u.nome) AS foto_alt,
    COALESCE(art.cover_url, '') AS cover_url,
    COALESCE(art.cover_alt, COALESCE(a.nome_comercial, u.nome)) AS cover_alt
FROM artesaos art
JOIN usuarios u ON u.id = art.usuario_id
LEFT JOIN atelies a ON a.artesao_id = art.id
WHERE u.status = 'ATIVO'
ORDER BY art.criado_em DESC;
"""


DEFAULT_PRODUCT_IMAGE = "/media/peca.webp"
DEFAULT_PRODUCT_ALT = "Ilustração de acervo; fotografia indisponível"
ILLUSTRATIVE_ALT_SUFFIX = "imagem ilustrativa gerada por IA"
DB_PRODUCT_ILLUSTRATIONS: dict[str, str] = {
    "db77e5e7-504e-4540-8a25-1d7a1d41c14e": "/media/produtos/boneco-de-barro-db.webp",
}

DEFAULT_ARTISAN_PHOTO = "/media/artesao.webp"
DEFAULT_ARTISAN_ALT = "Retrato indisponível"
DEFAULT_ARTISAN_COVER = "/media/capa.webp"
DEFAULT_ARTISAN_COVER_ALT = "Grafismo ilustrativo"
ARTISAN_ILLUSTRATIVE_ALT_SUFFIX = "cena ilustrativa do ofício gerada por IA"
CRAFT_HUB_ILLUSTRATIONS: dict[tuple[str, str], str] = {
    ("cerâmica figurativa", "alto do moura"): "/media/artesaos/ceramica-alto-do-moura.webp",
    ("cerâmica figurativa", "caruaru"): "/media/artesaos/ceramica-alto-do-moura.webp",
    ("cerâmica figurativa", "tracunhaém"): "/media/artesaos/ceramica-tracunhaem.webp",
    ("couro", "alto do moura"): "/media/artesaos/couro-alto-do-moura.webp",
    ("xilogravura", "bezerros"): "/media/artesaos/xilogravura-bezerros.webp",
    ("papel machê", "bezerros"): "/media/artesaos/papel-mache-bezerros.webp",
    ("renda renascença", "pesqueira"): "/media/artesaos/renda-renascenca-pesqueira.webp",
    ("bordado", "passira"): "/media/artesaos/bordado-passira.webp",
}
CRAFT_FALLBACK_ILLUSTRATIONS: dict[str, str] = {
    "cerâmica figurativa": "/media/artesaos/ceramica-alto-do-moura.webp",
    "couro": "/media/artesaos/couro-alto-do-moura.webp",
    "xilogravura": "/media/artesaos/xilogravura-bezerros.webp",
    "papel machê": "/media/artesaos/papel-mache-bezerros.webp",
    "renda renascença": "/media/artesaos/renda-renascenca-pesqueira.webp",
    "bordado": "/media/artesaos/bordado-passira.webp",
}


def usable_media(url: str | None) -> bool:
    if not url:
        return False
    parsed = urlsplit(url)
    host = parsed.hostname or ""
    legacy_upload = host in {"", "localhost", "127.0.0.1"} and parsed.path.startswith("/uploads/")
    return not legacy_upload and host not in {"picsum.photos", "i.pravatar.cc"}


def _resolve_product_media(
    title: str,
    candidate_urls: list[str] | None = None,
    local_illustration: str | None = None,
) -> tuple[str, str, list[str] | None]:
    """Resolve foto real da peça, ilustração gerada por IA ou placeholder genérico."""
    gallery = [str(url) for url in (candidate_urls or []) if usable_media(url)]
    if gallery:
        return gallery[0], title, gallery
    if local_illustration and usable_media(local_illustration):
        return local_illustration, f"{title} ({ILLUSTRATIVE_ALT_SUFFIX})", None
    return DEFAULT_PRODUCT_IMAGE, DEFAULT_PRODUCT_ALT, None


def _resolve_artisan_photo(
    name: str,
    raw_photo_url: str | None,
    raw_photo_alt: str | None,
    technique: str,
    hub: str,
) -> tuple[str, str]:
    """Resolve retrato autêntico, cena ilustrativa do ofício gerada por IA ou placeholder."""
    if raw_photo_url and raw_photo_url != DEFAULT_ARTISAN_PHOTO and usable_media(raw_photo_url):
        return raw_photo_url, raw_photo_alt or name
    tech_key = (technique or "").strip().lower()
    hub_key = (hub or "").strip().lower()
    illustration = (
        CRAFT_HUB_ILLUSTRATIONS.get((tech_key, hub_key))
        or CRAFT_FALLBACK_ILLUSTRATIONS.get(tech_key)
    )
    if illustration and usable_media(illustration):
        return illustration, f"{name} ({ARTISAN_ILLUSTRATIVE_ALT_SUFFIX})"
    return DEFAULT_ARTISAN_PHOTO, DEFAULT_ARTISAN_ALT


def _is_uuid(value: str) -> bool:
    try:
        uuid.UUID(value)
        return True
    except (ValueError, TypeError):
        return False


@dataclass(frozen=True)
class CatalogSnapshot:
    produtos: list[ProdutoPublico]
    artesaos: list[ArtesaoPublico]
    cestas: list[list[str]]
    data_source: str
    db_connected: bool


class CatalogRepository:
    """Repositório híbrido: PostgreSQL em modo estritamente somente-leitura + fallback/complemento JSON."""

    def __init__(self, cache_ttl_seconds: float = 10.0) -> None:
        self._cache_ttl_seconds = cache_ttl_seconds
        self._cached_snapshot: CatalogSnapshot | None = None
        self._cached_at: float = 0.0

    def _load_local_payload(self) -> dict[str, Any]:
        raw = DATA_FILE.read_text(encoding="utf-8")
        return json.loads(raw)

    def _map_local_product(self, item: dict[str, Any]) -> ProdutoPublico:
        artisan_name = str(item["artesao"]).strip()
        artisan_id = build_artisan_id(artisan_name)
        product_id = str(item["id"])
        nome = str(item["nome"])
        tecnica = format_technique(str(item["tecnica"]))
        polo = str(item["polo"])
        categoria = item.get("categoria")
        raw_illustration = item.get("imagem")
        image_url, image_alt, gallery = _resolve_product_media(
            nome,
            local_illustration=str(raw_illustration).strip() if raw_illustration else None,
        )
        return ProdutoPublico(
            id=product_id,
            title=nome,
            artisan=artisan_name,
            artisanId=artisan_id,
            hub=polo,
            technique=tecnica,
            category=str(categoria) if categoria else None,
            price=float(item["preco"]),
            stock=int(item["estoque"]),
            active=True,
            imageUrl=image_url,
            imageAlt=image_alt,
            description=f"{nome}, produzido em {polo} pela técnica tradicional de {tecnica.lower()}.",
            gallery=gallery,
        )

    def _fetch_postgres_readonly(self) -> tuple[list[ProdutoPublico], list[ArtesaoPublico]] | None:
        if not USE_POSTGRES or not POSTGRES_DSN:
            return None

        try:
            with psycopg.connect(POSTGRES_DSN, connect_timeout=4) as conn:
                with conn.cursor() as cur:
                    cur.execute("BEGIN READ ONLY")
                    cur.execute(SQL_PECAS_PUBLICADAS)
                    pecas_rows = cur.fetchall()

                    cur.execute(SQL_ARTESAOS_ATIVOS)
                    artesaos_rows = cur.fetchall()
                    conn.commit()
        except Exception as exc:
            logger.warning(
                "PostgreSQL indisponível (%s); operando em modo local com catalogo.json.",
                type(exc).__name__,
            )
            return None

        db_products: list[ProdutoPublico] = []
        for row in pecas_rows:
            (
                pid,
                atelie_id,
                titulo,
                descricao,
                tipologia,
                preco,
                qtd_estoque,
                status,
                polo,
                artesao_id,
                artesao_nome,
                fotos,
            ) = row
            image_url, image_alt, gallery = _resolve_product_media(
                titulo,
                candidate_urls=[str(url) for url in (fotos or [])],
                local_illustration=DB_PRODUCT_ILLUSTRATIONS.get(pid),
            )
            stock_visivel = int(qtd_estoque) if status == "DISPONIVEL" else 0
            db_products.append(
                ProdutoPublico(
                    id=pid,
                    atelieId=atelie_id,
                    status=status,
                    title=titulo,
                    artisan=artesao_nome.strip(),
                    artisanId=artesao_id,
                    hub=polo,
                    technique=tipologia,
                    category=None,
                    price=float(preco),
                    stock=stock_visivel,
                    active=True,
                    imageUrl=image_url,
                    imageAlt=image_alt,
                    description=descricao,
                    gallery=gallery,
                )
            )

        db_artisans: list[ArtesaoPublico] = []
        for row in artesaos_rows:
            (
                aid,
                nome,
                polo,
                _nome_comercial,
                tecnica,
                bio,
                ano_inicio,
                foto_url,
                foto_alt,
                cover_url,
                cover_alt,
            ) = row
            db_artisans.append(
                ArtesaoPublico(
                    id=aid,
                    name=nome.strip(),
                    hub=polo,
                    technique=tecnica,
                    bio=bio or "",
                    since=ano_inicio,
                    photoUrl=foto_url if usable_media(foto_url) else DEFAULT_ARTISAN_PHOTO,
                    photoAlt=foto_alt if usable_media(foto_url) else DEFAULT_ARTISAN_ALT,
                    coverUrl=cover_url if usable_media(cover_url) else DEFAULT_ARTISAN_COVER,
                    coverAlt=cover_alt if usable_media(cover_url) else DEFAULT_ARTISAN_COVER_ALT,
                    pieces=[],
                )
            )

        return db_products, db_artisans

    def get_snapshot(self, force_refresh: bool = False) -> CatalogSnapshot:
        now = time.monotonic()
        if (
            not force_refresh
            and self._cached_snapshot is not None
            and (now - self._cached_at) < self._cache_ttl_seconds
        ):
            return self._cached_snapshot

        payload = self._load_local_payload()
        local_products = [self._map_local_product(p) for p in payload.get("produtos", [])]
        cestas = [[str(pid) for pid in cesta] for cesta in payload.get("cestas", [])]

        db_result = self._fetch_postgres_readonly()
        if db_result is not None:
            db_products, db_artisans = db_result
            merged_products = [*db_products, *local_products]
            data_source = "postgresql_read_only+local_json"
            db_connected = True
        else:
            db_artisans = []
            merged_products = local_products
            data_source = "local_json_only"
            db_connected = False

        merged_artisans = self._merge_artisans(db_artisans, local_products, merged_products)
        snapshot = CatalogSnapshot(
            produtos=merged_products,
            artesaos=merged_artisans,
            cestas=cestas,
            data_source=data_source,
            db_connected=db_connected,
        )
        self._cached_snapshot = snapshot
        self._cached_at = now
        return snapshot

    def _merge_artisans(
        self,
        db_artisans: list[ArtesaoPublico],
        local_products: list[ProdutoPublico],
        all_products: list[ProdutoPublico],
    ) -> list[ArtesaoPublico]:
        seen_slugs = {build_artisan_id(a.name) for a in db_artisans}
        artisans = list(db_artisans)

        for product in local_products:
            slug = build_artisan_id(product.artisan)
            if slug in seen_slugs:
                continue
            seen_slugs.add(slug)
            artisans.append(
                ArtesaoPublico(
                    id=slug,
                    name=product.artisan,
                    hub=product.hub,
                    technique=product.technique,
                    bio=f"Mestre artesão de {product.hub}, referência em {product.technique.lower()} no artesanato pernambucano.",
                    since=None,
                    photoUrl=DEFAULT_ARTISAN_PHOTO,
                    photoAlt=DEFAULT_ARTISAN_ALT,
                    coverUrl=DEFAULT_ARTISAN_COVER,
                    coverAlt=DEFAULT_ARTISAN_COVER_ALT,
                    pieces=[],
                )
            )

        pieces_by_artisan_id: dict[str, list[ProdutoPublico]] = {}
        pieces_by_slug: dict[str, list[ProdutoPublico]] = {}
        for prod in all_products:
            pieces_by_artisan_id.setdefault(prod.artisanId, []).append(prod)
            pieces_by_slug.setdefault(build_artisan_id(prod.artisan), []).append(prod)

        enriched: list[ArtesaoPublico] = []
        for artisan in artisans:
            pieces = (
                pieces_by_artisan_id.get(artisan.id)
                or pieces_by_slug.get(build_artisan_id(artisan.name))
                or []
            )
            technique = artisan.technique or (pieces[0].technique if pieces else "")
            photo_url, photo_alt = _resolve_artisan_photo(
                artisan.name,
                artisan.photoUrl,
                artisan.photoAlt,
                technique,
                artisan.hub,
            )
            enriched.append(
                artisan.model_copy(
                    update={
                        "technique": technique,
                        "photoUrl": photo_url,
                        "photoAlt": photo_alt,
                        "pieces": pieces,
                    }
                )
            )
        return enriched

    def list_products(
        self,
        page: int = 1,
        limit: int = 10,
        technique: str | None = None,
        hub: str | None = None,
    ) -> tuple[list[ProdutoPublico], PaginationMeta, str]:
        snapshot = self.get_snapshot()
        items = snapshot.produtos
        if technique:
            tech_lower = technique.strip().lower()
            items = [p for p in items if p.technique.lower() == tech_lower]
        if hub:
            hub_lower = hub.strip().lower()
            items = [p for p in items if p.hub.lower() == hub_lower]

        paged, meta = paginate(items, page=page, limit=limit)
        return paged, meta, snapshot.data_source

    def get_product_by_id(self, product_id: str) -> tuple[ProdutoPublico | None, str]:
        snapshot = self.get_snapshot()
        for prod in snapshot.produtos:
            if prod.id == product_id:
                return prod, snapshot.data_source
        return None, snapshot.data_source

    def list_artisans(
        self, page: int = 1, limit: int = 10
    ) -> tuple[list[ArtesaoPublico], PaginationMeta, str]:
        snapshot = self.get_snapshot()
        paged, meta = paginate(snapshot.artesaos, page=page, limit=limit)
        return paged, meta, snapshot.data_source

    def get_artisan_by_id(self, artisan_id: str) -> tuple[ArtesaoPublico | None, str]:
        snapshot = self.get_snapshot()
        for artisan in snapshot.artesaos:
            if artisan.id == artisan_id:
                return artisan, snapshot.data_source
        if _is_uuid(artisan_id):
            return None, snapshot.data_source
        return None, snapshot.data_source


def paginate(
    items: list[Any], page: int = 1, limit: int = 10
) -> tuple[list[Any], PaginationMeta]:
    total_itens = len(items)
    safe_page = max(1, page)
    safe_limit = max(1, limit)
    total_paginas = max(1, math.ceil(total_itens / safe_limit))
    start = (safe_page - 1) * safe_limit
    dados = items[start : start + safe_limit]
    return dados, PaginationMeta(
        totalItens=total_itens,
        paginaAtual=safe_page,
        totalPaginas=total_paginas,
        itensPorPagina=safe_limit,
    )


catalog_repository = CatalogRepository()
