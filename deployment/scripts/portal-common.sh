# Shared by the installer and the domain migration. Do not source .env.
configure_portal(){
  node deployment/scripts/portal-config.mjs update "$@"
  chown root:zetavnc .env
  chmod 0640 .env
  local values
  values=$(node deployment/scripts/portal-config.mjs export)
  while IFS= read -r pair; do export "$pair"; done <<<"$values"
}
build_portal(){
  npm run build
  node deployment/scripts/portal-config.mjs check
}
mail_key(){
  local existing choice
  local -a helper=(runuser -u zetavnc -- node --env-file=.env deployment/scripts/mail-key.mjs)
  existing=$("${helper[@]}" status)
  if [[ -z $input_key ]]; then
    if [[ $existing == yes ]]; then
      if [[ ${yes:-0} == 0 && -t 0 ]]; then
        read -rp "SMTP2GO sudah ada: [L]ewati / [G]anti? " choice
        if [[ $choice == [Gg]* ]]; then existing=no; fi
      fi
    fi
    if [[ $existing == no ]]; then
      read -rs -p 'API key SMTP2GO (tersembunyi): ' input_key </dev/tty || return 1
      echo >&2
      [[ -n $input_key ]] || return 1
    fi
  fi
  key_summary=$(printf '%s' "$input_key" | "${helper[@]}")
  unset input_key
}
summary(){
  echo 'Firebase terisi: ya · frontend dibangun ulang: ya'
  echo "$key_summary"
  echo "Pengirim: no-reply@$MAIL_DOMAIN, info@$MAIL_DOMAIN, support@$MAIL_DOMAIN"
  echo "DNS: A/AAAA $WEB_HOST dan $ADMIN_HOST. Tambahkan $WEB_HOST ke Firebase Authorized domains, kedua host ke Turnstile."
  echo "SMTP2GO: verifikasi 3 CNAME, pasang DMARC, webhook dan penerusan balasan. Cloudflare: SSL Full (strict)."
  echo 'Login ulang di domain baru. Perpanjang domain lama untuk VNC DNS-only. Perbarui URL worker dan callback opsional.'
}
