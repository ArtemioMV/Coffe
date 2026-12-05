#!/bin/sh
# Simulacro de restauración: carga un dump en una base aislada, cuenta filas clave y la elimina.
# No toca la base real. Uso (desde la raíz del proyecto):
#   docker compose exec -T postgres sh -s < scripts/restore-check.sh   (lee el dump de /tmp/restore.dump)
# El dump se copia antes con: docker compose cp backups/<archivo>.dump postgres:/tmp/restore.dump
set -eu
db="restore_check_$(date -u +%Y%m%d%H%M%S)"
createdb -U "$POSTGRES_USER" "$db"
trap 'dropdb -U "$POSTGRES_USER" "$db"; rm -f /tmp/restore.dump' EXIT
pg_restore -U "$POSTGRES_USER" --no-owner --exit-on-error -d "$db" /tmp/restore.dump
psql -U "$POSTGRES_USER" -d "$db" -At -c "select 'migraciones=' || count(*) from _prisma_migrations where finished_at is not null" \
  -c "select 'usuarios=' || count(*) from \"User\"" -c "select 'platos=' || count(*) from \"Product\"" \
  -c "select 'pedidos=' || count(*) from \"Order\"" -c "select 'pagos=' || count(*) from \"Payment\""
echo "restauración correcta en base aislada $db (eliminada al terminar)"
