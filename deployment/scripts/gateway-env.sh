#!/usr/bin/env bash
# Source this file from the installer; the API key is never passed as an argument.
zeta_gateway_configured() {
  [[ -f $1 ]] || return 1
  awk -v field="${2:-GATEWAY_API_KEY}" '
    $0 ~ ("^[[:space:]]*" field "[[:space:]]*=") {
      value=substr($0,index($0,"=")+1)
      sub(/^[[:space:]]*/,"",value); sub(/[[:space:]]*$/,"",value)
    }
    END {
      if (value ~ /^\047.*\047$/ || value ~ /^".*"$/) value=substr(value,2,length(value)-2)
      else sub(/[[:space:]]*#.*/,"",value)
      if (value !~ /[^[:space:]]/) exit 1
    }
  ' "$1"
}
zeta_prompt_gateway() {
  if zeta_gateway_configured "$1"; then
    echo 'API key gateway sudah ada; konfigurasi dipertahankan.'
    return
  fi
  [[ ! -L $1 ]] || { echo '.env adalah symbolic link; isi API key secara manual pada file tujuan.' >&2; return 1; }
  local prompt='API key ZetaPay (input tidak ditampilkan): '
  if [[ -n ${ZETA_FINTAR_KEY:-} ]] || zeta_gateway_configured "$1" FINTAR_API_KEY; then
    prompt='API key ZetaPay (Enter untuk lewati, input tidak ditampilkan): '
  fi
  while :; do
    IFS= read -r -s -u 3 -p "$prompt" ZETA_GATEWAY_KEY || { echo >&2; return 1; }
    echo >&2
    [[ -z $ZETA_GATEWAY_KEY && $prompt == *lewati* ]] && return 0
    if [[ $ZETA_GATEWAY_KEY =~ [^[:space:]] && ! $ZETA_GATEWAY_KEY =~ [[:cntrl:]] ]] &&
       { [[ $ZETA_GATEWAY_KEY != *"'"* ]] || [[ $ZETA_GATEWAY_KEY != *\"* && $ZETA_GATEWAY_KEY != *\\* ]]; }; then break; fi
    echo 'API key tidak boleh kosong, mengandung karakter kontrol, atau menggabungkan petik satu dengan petik dua/backslash.' >&2
  done
}
zeta_save_gateway() {
  [[ -n ${ZETA_GATEWAY_KEY:-} ]] || return 0
  local file=$1 temp quote="'"
  [[ $ZETA_GATEWAY_KEY != *"'"* ]] || quote='"'
  [[ -f $file && ! -L $file ]] || { echo 'File .env tidak tersedia atau berupa symbolic link.' >&2; return 1; }
  temp=$(mktemp "$(dirname "$file")/.env.XXXXXXXX")
  if ! { cp --preserve=mode,ownership -- "$file" "$temp" && printf '\nGATEWAY_API_KEY=%s%s%s\n' "$quote" "$ZETA_GATEWAY_KEY" "$quote" >> "$temp" && mv -f -- "$temp" "$file"; }; then
    rm -f -- "$temp"
    unset ZETA_GATEWAY_KEY
    return 1
  fi
  unset ZETA_GATEWAY_KEY
}

zeta_prompt_fintar() {
  local file=$1 old_key= secret_field= prefix=
  [[ ! -L $file ]] || return 1
  if zeta_gateway_configured "$file" FINTAR_API_KEY; then
    old_key=$(awk -F= '/^FINTAR_API_KEY=ft_(live|test)_[A-Za-z0-9_-]+$/ {key=$2} END {print key}' "$file")
  else
    while :; do
      IFS= read -r -s -u 3 -p 'API key Fintar (opsional, Enter untuk lewati): ' ZETA_FINTAR_KEY || return 1
      echo >&2
      [[ -z $ZETA_FINTAR_KEY || $ZETA_FINTAR_KEY =~ ^ft_(live|test)_[A-Za-z0-9_-]+$ ]] && break
      echo 'Format key Fintar tidak valid. Gunakan key live atau test dari dashboard.' >&2
    done
  fi
  prefix=${ZETA_FINTAR_KEY:-$old_key}
  case "$prefix" in
    ft_live_*) secret_field=FINTAR_WEBHOOK_SECRET;;
    ft_test_*) secret_field=FINTAR_WEBHOOK_SECRET_TEST;;
    *) return 0;;
  esac
  zeta_gateway_configured "$file" "$secret_field" && return 0
  while :; do
    IFS= read -r -s -u 3 -p 'Signing secret webhook Fintar (Enter untuk atur nanti): ' ZETA_FINTAR_SIGNING || return 1
    echo >&2
    [[ $ZETA_FINTAR_SIGNING =~ ^[A-Za-z0-9_-]{0,250}$ ]] && break
    echo 'Signing secret mengandung karakter yang tidak didukung.' >&2
  done
  ZETA_FINTAR_FIELD=$secret_field
}
zeta_save_fintar() {
  [[ -n ${ZETA_FINTAR_KEY:-} || -n ${ZETA_FINTAR_SIGNING:-} ]] || return 0
  local file=$1 temp
  [[ -f $file && ! -L $file ]] || return 1
  temp=$(mktemp "$(dirname "$file")/.env.XXXXXXXX")
  if ! {
    cp --preserve=mode,ownership -- "$file" "$temp" &&
    {
      [[ -z ${ZETA_FINTAR_KEY:-} ]] || printf '\nFINTAR_API_KEY=%s\n' "$ZETA_FINTAR_KEY"
      [[ -z ${ZETA_FINTAR_SIGNING:-} ]] || printf '\n%s=%s\n' "$ZETA_FINTAR_FIELD" "$ZETA_FINTAR_SIGNING"
    } >> "$temp" &&
    mv -f -- "$temp" "$file"
  }; then
    rm -f -- "$temp"
    return 1
  fi
  unset ZETA_FINTAR_KEY ZETA_FINTAR_SIGNING ZETA_FINTAR_FIELD
}
