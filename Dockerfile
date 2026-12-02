# PVC Scout inference service (FastAPI + the evaluated pipeline).
# Build from the repository root:
#   docker build -t pvc-scout-api .
#   docker run -p 8000:8000 pvc-scout-api
FROM python:3.12-slim

WORKDIR /app

# Build deps for scipy/numpy wheels on slim images.
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/*

# Install Python dependencies first (better layer caching).
COPY requirements.txt api/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt -r api/requirements.txt

# Application code + evaluated artefacts + data (tracked via Git LFS).
COPY src/ src/
COPY api/ api/
COPY reports/ reports/
COPY data/ data/
COPY artifacts/ artifacts/

EXPOSE 8000
ENV PVC_LOG_LEVEL=INFO

CMD ["python", "-m", "uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]
