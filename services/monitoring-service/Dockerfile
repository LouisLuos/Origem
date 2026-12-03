FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY monitoring-service/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY origem_aed/ ./origem_aed/
COPY monitoring-service/monitoring/ ./monitoring/
CMD ["python", "-m", "uvicorn", "monitoring.api:app", "--host", "0.0.0.0", "--port", "3003"]
