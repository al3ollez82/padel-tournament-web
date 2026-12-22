# The JVT Padel server (functions "api" and "smm") for Azure Container Apps.
# Build from the repository's main folder:  docker build -f azure/server/Dockerfile -t jvt-server .
FROM denoland/deno:2.9.9
WORKDIR /app
COPY azure/server ./azure/server
COPY supabase/functions ./supabase/functions
RUN deno cache --config azure/server/deno.json azure/server/main.ts supabase/functions/api/index.ts supabase/functions/smm/index.ts
USER deno
EXPOSE 8000
CMD ["deno", "run", "--cached-only", "--config", "azure/server/deno.json", "--allow-net", "--allow-env", "--allow-sys", "azure/server/main.ts"]
