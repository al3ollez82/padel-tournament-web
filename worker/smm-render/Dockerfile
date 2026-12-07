# Reel render worker for the JVT Social Media Manager (26bj-1). Scales to zero: run it as a scheduled or on-demand job
# (Azure Container Apps Job, Google Cloud Run Job). It needs only two settings: SMM_URL and SMM_WORKER_SECRET.
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY render.mjs ./
USER node
CMD ["node", "render.mjs", "--max", "10"]
