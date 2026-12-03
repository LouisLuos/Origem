FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends iputils-ping && rm -rf /var/lib/apt/lists/*
COPY monitoring-service/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY origem_aed/ ./origem_aed/
COPY monitoring-service/monitoring/ ./monitoring/
CMD ["sh", "-c", "python -m uvicorn monitoring.api:app --host 0.0.0.0 --port ${PORT:-3003}"]
