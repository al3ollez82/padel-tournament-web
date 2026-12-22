# The database tools (azure/tools/db.sh) for a one-off Azure Container Apps job inside the private network.
# Build from the repository's main folder:  docker build -f azure/tools/Dockerfile --build-arg PG=17 -t jvt-db .
ARG PG=17
FROM postgres:${PG}
WORKDIR /app
COPY azure ./azure
COPY supabase/*.sql ./supabase/
USER postgres
ENTRYPOINT ["bash", "/app/azure/tools/db.sh"]
