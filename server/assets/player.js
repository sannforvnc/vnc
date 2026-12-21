const bridge = document.body.dataset.bridge === 'true'
const status = document.querySelector('#status')
const launch = document.querySelector('#launch')
const screen = document.querySelector('#screen')
const tell = text => { status.textContent = text }

async function api(path, body) {
  const res = await fetch((bridge ? '/api/' : '/main/api/') + path, {
    method: body ? 'POST' : 'GET',
    headers: body ? {'Content-Type':'application/json'} : {},
    body: JSON.stringify(body)
  })
  if (res.redirected || res.status === 401) {
    location.assign(bridge ? '/login' : '/masuk')
    throw Error('Masuk kembali untuk melanjutkan.')
  }
  if (!res.ok) {
    const error = res.headers.get('content-type')?.includes('json')
      ? (await res.json()).error
      : new DOMParser().parseFromString(await res.text(), 'text/html').querySelector('main p')?.textContent
    throw Error(error || 'Permintaan gagal. Periksa daftar sesi.')
  }
  return res.json()
}

if (launch) {
  if (bridge) api('placement').then(({regions}) => {
    for (const r of regions) {
      if (r.id && r.status === 'Online') launch.elements.region.add(new Option(r.name, r.id))
    }
  }).catch(() => tell('Daftar region belum tersedia.'))
  launch.onsubmit = async event => {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(launch))
    data.game = Number(data.game)
    launch.querySelector('button').disabled = true
    tell('Menyiapkan game…')
    try {
      const {id} = await api('start', data)
      location.assign('/main/' + id)
    } catch (error) {
      tell(error.message)
      launch.querySelector('button').disabled = false
    }
  }
}

for (const button of document.querySelectorAll('[data-restart]')) {
  button.onclick = async () => {
    button.disabled = true
    tell('Menyiapkan sesi…')
    try {
      const {id} = await api('restart', {id:button.dataset.restart})
      location.assign('/main/' + id)
    } catch (error) {
      tell(error.message)
      button.disabled = false
    }
  }
}

if (screen) {
  const {id} = screen.dataset
  const modal = document.querySelector('dialog')
  document.querySelector('#stop').onclick = () => modal.showModal()
  document.querySelector('#retry').onclick = () => location.reload()
  document.querySelector('#confirm').onclick = async event => {
    event.target.disabled = true
    try {
      await api('session', {id, action:'stop'})
      location.replace('/main/')
    } catch (error) {
      modal.close()
      tell(error.message)
      event.target.disabled = false
    }
  }
  tell('Menyambungkan layar…')
  try {
    const [{default:RFB}, {password}] = await Promise.all([
      import('./novnc/core/rfb.js'), api('access', {id})
    ])
    const url = location.origin.replace(/^http/, 'ws') + (bridge ? '/vnc/' : '/main/ws/') + id
    const viewer = new RFB(screen, url, {credentials:{password}, wsProtocols:['binary']})
    viewer.scaleViewport = true
    viewer.qualityLevel = 4
    viewer.compressionLevel = 8
    const timer = setTimeout(() => viewer.disconnect(), 20000)
    viewer.addEventListener('connect', () => { clearTimeout(timer); tell('Terhubung') })
    viewer.addEventListener('disconnect', () => {
      clearTimeout(timer)
      tell('Layar terputus. Tekan Sambung ulang untuk melanjutkan.')
    })
    const held = new Map()
    function release(pointer) {
      const key = held.get(pointer)
      if (key) viewer.sendKey(key, null, false)
      held.delete(pointer)
    }
    for (const button of document.querySelectorAll('[data-key]')) {
      const key = Number(button.dataset.key)
      button.onpointerdown = e => {
        e.preventDefault()
        button.setPointerCapture(e.pointerId)
        held.set(e.pointerId, key)
        viewer.sendKey(key, null, true)
      }
      button.onlostpointercapture = button.onpointercancel = button.onpointerup = e => release(e.pointerId)
      button.onclick = e => { if (!e.detail) viewer.sendKey(key, null) }
    }
    window.addEventListener('blur', () => { for (const p of held.keys()) release(p) })
    window.addEventListener('pagehide', () => viewer.disconnect())
  } catch (error) { tell('Tidak dapat menyambungkan layar. Periksa sesi lalu coba lagi.') }
}
