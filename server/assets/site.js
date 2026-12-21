const theme = document.querySelector("#theme");
const root = document.documentElement;
root.dataset.theme = localStorage.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
theme.onclick = () => {
  localStorage.theme = root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
};
document.addEventListener("click", async ({target}) => {
  if (target.dataset.copy) {
    try {
      await navigator.clipboard.writeText(target.dataset.copy);
      target.textContent = "Tersalin";
    } catch {
      target.textContent = "Salin secara manual";
    }
  }
});
const form = document.querySelector("#deposit");
if (form) {
  const summary = form.querySelector("output");
  const amount = form.querySelector("#amount");
  function render() {
    const n = Number(amount.value);
    const methods = [...form.querySelectorAll("[name=method]")];
    for (const m of methods) {
      m.disabled = n < Number(m.dataset.min) || n > Number(m.dataset.max);
      if (m.disabled) m.checked = false;
    }
    const selected = methods.find(m => m.checked) || methods.find(m => !m.disabled);
    form.querySelector("button:not([type])").disabled = !selected;
    if (!selected) {
      summary.textContent = "Nominal di luar batas metode pembayaran.";
      return;
    }
    selected.checked = true;
    const qr = selected.value === "qris";
    const fee = summary.dataset.bearer === "merchant" ? 0 : qr ?
      Math.ceil(7*n/1000)+(n>250000?700:250) : n>1000000 ? Math.ceil(n/100) : 5000;
    const money = x => "Rp" + x.toLocaleString("id-ID");
    summary.textContent = money(n)+" + estimasi biaya "+money(fee)+" = "+money(n+fee)+
      " · Berlaku "+(qr ? 60 : summary.dataset.va)+" menit. Ikuti total akhir pada tagihan.";
  }
  form.oninput = render;
  for (const btn of form.querySelectorAll("[data-amount]")) btn.onclick = () => {
    amount.value = btn.dataset.amount;
    render();
  };
  render();
}
setInterval(() => {
  const el = document.querySelector("[data-until]");
  if (!el) return;
  const t = Math.ceil(Number(el.dataset.until) - Date.now()/1000);
  if (t<=0) {location.reload();return;}
  el.textContent = Math.floor(t/60)+":"+String(t%60).padStart(2,"0");
},1000);

const upload = document.querySelector('#upload')
if (upload) upload.onsubmit = async event => {
  event.preventDefault()
  const data = new FormData(upload)
  const button = upload.querySelector('button')
  button.disabled = true
  try {
    const res = await fetch('/admin/jar?' + new URLSearchParams({title:data.get('title'),online:data.has('online')}), {method:'POST',body:data.get('jar')})
    if (res.status === 201) return location.reload()
    upload.querySelector('output').textContent = 'Gagal. Periksa berkas, ukuran dan sesi admin.'
  } catch {
    upload.querySelector('output').textContent = 'Koneksi terputus. Periksa katalog sebelum mengulang.'
  } finally { button.disabled = false }
}

for (const menu of document.querySelectorAll('.menu')) {
  for (const link of menu.querySelectorAll('a')) {
    if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page')
  }
  if (menu.childElementCount <= 4) continue
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = 'Semua menu'
  button.setAttribute('aria-expanded', 'false')
  button.onclick = () => {
    const open = button.getAttribute('aria-expanded') !== 'true'
    button.setAttribute('aria-expanded', String(open))
    button.textContent = open ? 'Ringkas menu' : 'Semua menu'
  }
  menu.append(button)
}
