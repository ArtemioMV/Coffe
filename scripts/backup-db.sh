#!/bin/sh
set -eu
mkdir -p /backups
while :; do
  day=$(date -u +%Y%m%d)
  file="/backups/restaurant-$day.dump"
  if [ ! -f "$file" ]; then
    if pg_dump -h postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$file.tmp" && pg_restore --list "$file.tmp" >/dev/null; then
      mv "$file.tmp" "$file"
      date -u +%s >/backups/last-success
      echo 'Respaldo diario guardado y archivo verificado'
      retention="${BACKUP_RETENTION_DAYS:-30}"
      case "$retention" in
        ''|*[!0-9]*) retention=30 ;;
      esac
      if [ "$retention" -gt 0 ]; then
        find /backups -maxdepth 1 -type f -name 'restaurant-*.dump' -mtime "+$retention" -delete 2>/dev/null || true
      fi
    else
      echo 'Fallo en respaldo; se reintentará'
    fi
  fi
  month=$(date -u +%Y%m)
  checked=$(cat /backups/last-restore-month 2>/dev/null || true)
  if [ -f "$file" ] && [ "$checked" != "$month" ]; then
    restore_db="restaurant_restore_check_$(date -u +%Y%m%d%H%M%S)"
    case "$restore_db" in restaurant_restore_check_[0-9]*) ;; *) exit 1 ;; esac
    if createdb -h postgres -U "$POSTGRES_USER" "$restore_db"; then
      if pg_restore -h postgres -U "$POSTGRES_USER" --no-owner --exit-on-error -d "$restore_db" "$file" >"/backups/restore-$month.log" 2>&1; then
        printf '%s' "$month" >/backups/last-restore-month
        echo 'Restauración mensual comprobada en base aislada'
      else
        echo 'Fallo de restauración de prueba; revisar registro privado'
      fi
      dropdb -h postgres -U "$POSTGRES_USER" "$restore_db"
    fi
  fi
  sleep 3600
done
