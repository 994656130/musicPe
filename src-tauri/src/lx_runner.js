/*
 * MusicPe 洛雪（LX Music）自定义源宿主 shim。
 * 运行在本地宿主服务提供的隔离 iframe 中：脚本只能通过 lx.* 与宿主通信，
 * 所有 HTTP/加密/解压请求都转发给本地宿主服务完成。
 */
(function () {
  'use strict'

  const params = new URLSearchParams(location.search)
  const token = params.get('token') || ''
  const meta = globalThis.__LX_META__ || {}

  const ALL_SOURCES = ['kw', 'kg', 'tx', 'wy', 'mg', 'local']
  const SUPPORT_QUALITYS = {
    kw: ['128k', '320k', 'flac', 'flac24bit'],
    kg: ['128k', '320k', 'flac', 'flac24bit'],
    tx: ['128k', '320k', 'flac', 'flac24bit'],
    wy: ['128k', '320k', 'flac', 'flac24bit'],
    mg: ['128k', '320k', 'flac', 'flac24bit'],
    local: [],
  }
  const SUPPORT_ACTIONS = {
    kw: ['musicUrl'],
    kg: ['musicUrl'],
    tx: ['musicUrl'],
    wy: ['musicUrl'],
    mg: ['musicUrl'],
    local: ['musicUrl', 'lyric', 'pic'],
  }
  const EVENT_NAMES = {
    request: 'request',
    inited: 'inited',
    updateAlert: 'updateAlert',
    showConfigView: 'showConfigView',
  }
  const eventNames = Object.values(EVENT_NAMES)

  let isInited = false
  let isShowedUpdateAlert = false
  let requestHandler = null

  const post = (data) => {
    try {
      window.parent.postMessage(Object.assign({ __musicpe_lx: true }, data), '*')
    } catch (_) {}
  }

  // ---------- Buffer polyfill（对齐 Node Buffer 常用子集） ----------
  const ENCODINGS = {
    utf8: 'utf-8',
    'utf-8': 'utf-8',
    hex: 'hex',
    base64: 'base64',
    base64url: 'base64url',
    latin1: 'latin1',
    binary: 'latin1',
    ascii: 'ascii',
    utf16le: 'utf16le',
    ucs2: 'utf16le',
    'utf-16le': 'utf16le',
  }

  const encName = (enc) => ENCODINGS[String(enc || 'utf8').toLowerCase()] || 'utf-8'

  const bytesToBinaryString = (bytes) => {
    let out = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
    }
    return out
  }

  const binaryStringToBytes = (str) => {
    const out = new Uint8Array(str.length)
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff
    return out
  }

  const encodeString = (str, enc) => {
    const name = encName(enc)
    if (name === 'utf-8') return new TextEncoder().encode(str)
    if (name === 'hex') {
      const out = new Uint8Array(Math.floor(str.length / 2))
      for (let i = 0; i < out.length; i++) out[i] = parseInt(str.substr(i * 2, 2), 16) || 0
      return out
    }
    if (name === 'base64') return binaryStringToBytes(atob(str.replace(/\s+/g, '')))
    if (name === 'base64url') {
      let s = str.replace(/-/g, '+').replace(/_/g, '/')
      while (s.length % 4) s += '='
      return binaryStringToBytes(atob(s))
    }
    if (name === 'latin1') return binaryStringToBytes(str)
    if (name === 'ascii') {
      const out = new Uint8Array(str.length)
      for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0x7f
      return out
    }
    if (name === 'utf16le') {
      const out = new Uint8Array(str.length * 2)
      for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i)
        out[i * 2] = code & 0xff
        out[i * 2 + 1] = code >> 8
      }
      return out
    }
    return new TextEncoder().encode(str)
  }

  const decodeBytes = (bytes, enc) => {
    const name = encName(enc)
    if (name === 'utf-8') return new TextDecoder('utf-8').decode(bytes)
    if (name === 'hex') {
      let out = ''
      for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0')
      return out
    }
    if (name === 'base64') return btoa(bytesToBinaryString(bytes))
    if (name === 'base64url') {
      return btoa(bytesToBinaryString(bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    }
    if (name === 'latin1' || name === 'ascii') return bytesToBinaryString(bytes)
    if (name === 'utf16le') {
      let out = ''
      for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8))
      return out
    }
    return new TextDecoder('utf-8').decode(bytes)
  }

  class LxBuffer extends Uint8Array {
    static from(value, encoding) {
      if (typeof value === 'string') return new LxBuffer(encodeString(value, encoding))
      if (value instanceof ArrayBuffer) return new LxBuffer(new Uint8Array(value.slice(0)))
      if (ArrayBuffer.isView(value)) {
        return new LxBuffer(new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)))
      }
      if (Array.isArray(value)) return new LxBuffer(value)
      if (value && typeof value === 'object' && value.type === 'Buffer' && Array.isArray(value.data)) {
        return new LxBuffer(value.data)
      }
      throw new TypeError('Buffer.from: invalid value')
    }

    static alloc(size, fill, encoding) {
      const buffer = new LxBuffer(size)
      if (fill !== undefined) buffer.fill(fill, 0, size, encoding)
      return buffer
    }

    static allocUnsafe(size) {
      return new LxBuffer(size)
    }

    static isBuffer(value) {
      return value instanceof LxBuffer
    }

    static byteLength(value, encoding) {
      if (typeof value === 'string') return encodeString(value, encoding).length
      return value.byteLength || value.length || 0
    }

    static concat(list, totalLength) {
      const items = (list || []).map((item) => (item instanceof Uint8Array ? item : LxBuffer.from(item)))
      const total = totalLength == null ? items.reduce((sum, item) => sum + item.length, 0) : totalLength
      const out = new LxBuffer(total)
      let offset = 0
      for (const item of items) {
        if (offset >= total) break
        const part = item.length > total - offset ? item.subarray(0, total - offset) : item
        out.set(part, offset)
        offset += part.length
      }
      return out
    }

    toString(encoding, start, end) {
      const from = start || 0
      const to = end == null ? this.length : end
      return decodeBytes(this.subarray(from, to), encoding)
    }

    slice(start, end) {
      const view = this.subarray(start, end)
      const out = new LxBuffer(view.length)
      out.set(view)
      return out
    }

    subarray(start, end) {
      const view = super.subarray(start, end)
      return new LxBuffer(view.buffer, view.byteOffset, view.byteLength)
    }

    equals(other) {
      const target = other instanceof Uint8Array ? other : LxBuffer.from(other)
      if (target.length !== this.length) return false
      for (let i = 0; i < this.length; i++) if (this[i] !== target[i]) return false
      return true
    }

    compare(other) {
      const target = other instanceof Uint8Array ? other : LxBuffer.from(other)
      const length = Math.min(this.length, target.length)
      for (let i = 0; i < length; i++) {
        if (this[i] !== target[i]) return this[i] < target[i] ? -1 : 1
      }
      return this.length === target.length ? 0 : this.length < target.length ? -1 : 1
    }

    copy(target, targetStart = 0, start = 0, end = this.length) {
      const source = this.subarray(start, end)
      const dest = target instanceof LxBuffer ? target : LxBuffer.from(target)
      const count = Math.min(source.length, dest.length - targetStart)
      dest.set(source.subarray(0, count), targetStart)
      return count
    }

    write(str, offset = 0, length, encoding) {
      const bytes = encodeString(String(str), encoding)
      const max = length == null ? this.length - offset : Math.min(length, this.length - offset)
      const count = Math.min(bytes.length, Math.max(0, max))
      this.set(bytes.subarray(0, count), offset)
      return count
    }

    fill(value, start = 0, end = this.length, encoding) {
      if (typeof value === 'string') {
        const bytes = encodeString(value, encoding)
        for (let i = start; i < end; i++) this[i] = bytes[(i - start) % bytes.length]
      } else {
        super.fill(value & 0xff, start, end)
      }
      return this
    }

    indexOf(value, byteOffset = 0, encoding) {
      const needle = typeof value === 'number' ? [value & 0xff] : Array.from(encodeString(String(value), encoding))
      if (!needle.length) return Math.min(Math.max(0, byteOffset), this.length)
      outer: for (let i = Math.max(0, byteOffset); i <= this.length - needle.length; i++) {
        for (let j = 0; j < needle.length; j++) if (this[i + j] !== needle[j]) continue outer
        return i
      }
      return -1
    }

    includes(value, byteOffset, encoding) {
      return this.indexOf(value, byteOffset, encoding) !== -1
    }

    readUInt8(offset = 0) { return this[offset] }
    readInt8(offset = 0) { return (this[offset] << 24) >> 24 }
    readUInt16BE(offset = 0) { return (this[offset] << 8) | this[offset + 1] }
    readUInt16LE(offset = 0) { return this[offset] | (this[offset + 1] << 8) }
    readUInt32BE(offset = 0) {
      return ((this[offset] << 24) >>> 0) + (this[offset + 1] << 16) + (this[offset + 2] << 8) + this[offset + 3]
    }
    readUInt32LE(offset = 0) {
      return this[offset] + (this[offset + 1] << 8) + (this[offset + 2] << 16) + ((this[offset + 3] << 24) >>> 0)
    }
    readInt32BE(offset = 0) {
      return (this[offset] << 24) | (this[offset + 1] << 16) | (this[offset + 2] << 8) | this[offset + 3]
    }
    readInt32LE(offset = 0) {
      return this[offset] | (this[offset + 1] << 8) | (this[offset + 2] << 16) | (this[offset + 3] << 24)
    }
    writeUInt8(value, offset = 0) { this[offset] = value & 0xff; return offset + 1 }
    writeUInt16BE(value, offset = 0) {
      this[offset] = (value >>> 8) & 0xff
      this[offset + 1] = value & 0xff
      return offset + 2
    }
    writeUInt16LE(value, offset = 0) {
      this[offset] = value & 0xff
      this[offset + 1] = (value >>> 8) & 0xff
      return offset + 2
    }
    writeUInt32BE(value, offset = 0) {
      this[offset] = (value >>> 24) & 0xff
      this[offset + 1] = (value >>> 16) & 0xff
      this[offset + 2] = (value >>> 8) & 0xff
      this[offset + 3] = value & 0xff
      return offset + 4
    }
    writeUInt32LE(value, offset = 0) {
      this[offset] = value & 0xff
      this[offset + 1] = (value >>> 8) & 0xff
      this[offset + 2] = (value >>> 16) & 0xff
      this[offset + 3] = (value >>> 24) & 0xff
      return offset + 4
    }
    toJSON() {
      return { type: 'Buffer', data: Array.from(this) }
    }
  }

  globalThis.Buffer = LxBuffer

  const toBase64 = (value) => {
    if (typeof value === 'string') return decodeBytes(encodeString(value, 'utf8'), 'base64')
    if (value instanceof ArrayBuffer) return decodeBytes(new Uint8Array(value), 'base64')
    if (ArrayBuffer.isView(value)) return decodeBytes(new Uint8Array(value.buffer, value.byteOffset, value.byteLength), 'base64')
    if (Array.isArray(value)) return decodeBytes(new Uint8Array(value), 'base64')
    return decodeBytes(encodeString(String(value), 'utf8'), 'base64')
  }

  // ---------- 宿主 RPC ----------
  const cryptoUrl = () => '/lx/crypto?token=' + encodeURIComponent(token)

  const syncJson = (body) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', cryptoUrl(), false)
    xhr.setRequestHeader('Content-Type', 'application/json')
    xhr.send(JSON.stringify(body))
    if (xhr.status !== 200) {
      let message = '音源工具调用失败'
      try { message = JSON.parse(xhr.responseText).error || message } catch (_) {}
      throw new Error(message)
    }
    return JSON.parse(xhr.responseText)
  }

  const asyncJson = (body) => fetch(cryptoUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((res) => res.json().then((data) => {
    if (!res.ok || data.error) throw new Error((data && data.error) || '音源工具调用失败')
    return data
  }))

  const cryptoUtils = {
    md5(str) {
      if (typeof str === 'string') return syncJson({ op: 'md5', data: str }).hex
      return syncJson({ op: 'md5', data: toBase64(str), dataBase64: true }).hex
    },
    aesEncrypt(buffer, mode, key, iv) {
      const res = syncJson({
        op: 'aesEncrypt',
        mode: String(mode),
        data: toBase64(buffer),
        key: toBase64(key),
        iv: iv == null ? null : toBase64(iv),
      })
      return LxBuffer.from(res.base64, 'base64')
    },
    rsaEncrypt(buffer, key) {
      const res = syncJson({ op: 'rsaEncrypt', data: toBase64(buffer), key: String(key) })
      return LxBuffer.from(res.base64, 'base64')
    },
    randomBytes(size) {
      const res = syncJson({ op: 'randomBytes', size: Number(size) || 0 })
      return LxBuffer.from(res.base64, 'base64')
    },
  }

  const zlibUtils = {
    inflate(buf) {
      return asyncJson({ op: 'inflate', data: toBase64(buf) }).then((res) => LxBuffer.from(res.base64, 'base64'))
    },
    deflate(data) {
      return asyncJson({ op: 'deflate', data: toBase64(data) }).then((res) => LxBuffer.from(res.base64, 'base64'))
    },
  }

  function request(url, options, callback) {
    const opts = options || {}
    const controller = new AbortController()
    let aborted = false
    const payload = {
      url: String(url),
      method: String(opts.method || 'get').toUpperCase(),
      headers: {},
    }
    if (opts.headers && typeof opts.headers === 'object') {
      for (const [name, value] of Object.entries(opts.headers)) {
        if (value != null) payload.headers[String(name)] = String(value)
      }
    }
    if (typeof opts.timeout === 'number' && opts.timeout > 0) payload.timeoutMs = opts.timeout
    if (opts.form && typeof opts.form === 'object') {
      payload.form = opts.form
    } else if (opts.formData && typeof opts.formData === 'object') {
      payload.formData = opts.formData
    } else if (opts.body !== undefined && opts.body !== null) {
      if (typeof opts.body === 'string') {
        payload.body = opts.body
      } else if (opts.body instanceof Uint8Array || opts.body instanceof ArrayBuffer) {
        payload.body = toBase64(opts.body)
        payload.bodyBase64 = true
      } else {
        payload.body = JSON.stringify(opts.body)
        payload.bodyType = 'json'
      }
    }

    fetch('/lx/http?token=' + encodeURIComponent(token), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (aborted) return
        if (!ok || data.error) throw new Error((data && data.error) || '请求失败')
        const raw = LxBuffer.from(data.rawBase64 || '', 'base64')
        const text = raw.toString('utf8')
        let body
        try { body = JSON.parse(text) } catch (_) { body = text }
        const resp = {
          statusCode: data.statusCode,
          statusMessage: data.statusMessage || '',
          headers: data.headers || {},
          bytes: raw.length,
          raw,
          body,
        }
        callback.call(null, null, resp, body)
      })
      .catch((err) => {
        if (aborted) return
        callback.call(null, err instanceof Error ? err : new Error(String(err)), null, null)
      })

    return () => {
      aborted = true
      controller.abort()
    }
  }

  const normalizeInit = (info) => {
    if (!info || typeof info !== 'object' || !info.sources || typeof info.sources !== 'object') return null
    const sources = {}
    for (const source of ALL_SOURCES) {
      const userSource = info.sources[source]
      if (!userSource || userSource.type !== 'music') continue
      const allowedActions = SUPPORT_ACTIONS[source] || []
      const allowedQualitys = SUPPORT_QUALITYS[source] || []
      const userActions = Array.isArray(userSource.actions) ? userSource.actions : []
      const userQualitys = Array.isArray(userSource.qualitys) ? userSource.qualitys : []
      sources[source] = {
        type: 'music',
        name: typeof userSource.name === 'string' ? userSource.name.slice(0, 64) : undefined,
        actions: allowedActions.filter((action) => userActions.includes(action)),
        qualitys: allowedQualitys.filter((quality) => userQualitys.includes(quality)),
      }
    }
    return Object.keys(sources).length ? sources : null
  }

  function send(eventName, data) {
    return new Promise((resolve, reject) => {
      if (!eventNames.includes(eventName)) return reject(new Error('The event is not supported: ' + eventName))
      if (eventName === EVENT_NAMES.inited) {
        if (isInited) return reject(new Error('Script is inited'))
        isInited = true
        const sources = normalizeInit(data)
        if (!sources) {
          const message = '初始化信息无效'
          post({ type: 'init-error', message })
          return reject(new Error(message))
        }
        post({ type: 'inited', sources })
        return resolve()
      }
      if (eventName === EVENT_NAMES.updateAlert) {
        if (isShowedUpdateAlert) return reject(new Error('The update alert can only be called once.'))
        isShowedUpdateAlert = true
        post({
          type: 'updateAlert',
          log: String((data && data.log) || '').slice(0, 1024),
          updateUrl: data && typeof data.updateUrl === 'string' ? data.updateUrl : undefined,
        })
        return resolve()
      }
      if (eventName === EVENT_NAMES.showConfigView) {
        // 新版 LX 源的配置面板事件：宿主暂不展示配置视图，静默忽略
        return resolve()
      }
      reject(new Error('The event is not supported: ' + eventName))
    })
  }

  function on(eventName, handler) {
    if (!eventNames.includes(eventName)) return Promise.reject(new Error('The event is not supported: ' + eventName))
    if (eventName === EVENT_NAMES.request) {
      requestHandler = handler
      return Promise.resolve()
    }
    if (eventName === EVENT_NAMES.showConfigView) {
      // 新版 LX 源的配置视图回调：宿主暂不展示，接受注册但不调用
      return Promise.resolve()
    }
    return Promise.reject(new Error('The event is not supported: ' + eventName))
  }

  globalThis.lx = {
    EVENT_NAMES,
    request,
    send,
    on,
    utils: {
      crypto: cryptoUtils,
      buffer: {
        from: (...args) => LxBuffer.from(...args),
        bufToString: (buf, format) => LxBuffer.from(buf, 'binary').toString(format),
      },
      zlib: zlibUtils,
    },
    currentScriptInfo: {
      name: meta.name || '',
      description: meta.description || '',
      version: meta.version || '',
      author: meta.author || '',
      homepage: meta.homepage || '',
      rawScript: meta.rawScript || '',
    },
    version: '2.0.0',
    env: 'desktop',
  }

  window.addEventListener('message', (event) => {
    const msg = event.data
    if (!msg || msg.__musicpe_lx !== true || msg.type !== 'request') return
    const requestId = msg.requestId
    const reply = (data) => post(Object.assign({ type: 'response', requestId }, data))
    if (typeof requestHandler !== 'function') return reply({ ok: false, error: 'Request event is not defined' })
    Promise.resolve()
      .then(() => requestHandler.call(null, { source: msg.source, action: msg.action, info: msg.info }))
      .then((result) => {
        if (msg.action === 'musicUrl' || msg.action === 'pic') {
          if (typeof result !== 'string' || result.length > 2048 || !/^https?:/.test(result)) throw new Error('failed')
        }
        reply({ ok: true, result })
      })
      .catch((err) => reply({ ok: false, error: err && err.message ? String(err.message) : String(err) }))
  })

  window.addEventListener('error', (event) => {
    if (isInited) return
    isInited = true
    const message = String(event.message || '脚本初始化失败').replace(/^Uncaught\s*/, '').slice(0, 1024)
    post({ type: 'init-error', message })
  })

  window.addEventListener('unhandledrejection', (event) => {
    if (isInited) return
    isInited = true
    const reason = event.reason
    const message = String((reason && reason.message) || reason || '脚本初始化失败').slice(0, 1024)
    post({ type: 'init-error', message })
  })
})()
