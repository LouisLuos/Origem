FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY catalog-service/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY origem_aed/ ./origem_aed/
COPY catalog-service/app/ ./app/
COPY catalog-service/data/ ./data/
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "3001"]
