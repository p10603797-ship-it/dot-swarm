// Dot Swarm • The anatomy is a sculpted, static surface. Only assigned tasks
// become interactive lights, and only shared evidence creates connections.
// For the anatomical data and licence see assets/CREDITS.txt.
const palette = {
  queued: '#6e7789', researching: '#1771ff', analysing: '#8a49ff',
  completed: '#2aee91', uncertain: '#ffa62f', failed: '#ff4a61', skipped: '#484e5f'
}
const clamp = (x, min, max) => Math.max(min, Math.min(max, x))
const ease = x => (x = clamp(x, 0, 1), x * x * (3 - 2 * x))
const fibersURL = new URL('./assets/neural.jpg', import.meta.url)
const modelURL = new URL('./assets/cortex.bin', import.meta.url)
let shape
async function loadModel() {
  const response = await fetch(modelURL)
  if (!response.ok) throw new Error('Missing brain geometry')
  const raw = await response.arrayBuffer()
  const [count, triangles] = new Uint32Array(raw, 0, 2)
  if (count < 500 || count > 65535 || 8 + count * 10 + triangles * 6 !== raw.byteLength)
    throw new Error('Invalid brain geometry')
  const positions = new Int16Array(raw, 8, count * 3)
  const data = new DataView(raw, 8 + count * 6)
  const attributes = new Float32Array(count * 7)
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 3; j++) {
      attributes[i * 7 + j] = positions[i * 3 + j] / 30000
      attributes[i * 7 + 3 + j] = data.getInt8(i * 4 + j) / 127
    }
    attributes[i * 7 + 6] = data.getUint8(i * 4 + 3) / 255
  }
  const fibers = new Image()
  fibers.src = fibersURL.href
  await fibers.decode().catch(()=>{})
  return {attributes, faces: new Uint16Array(raw, 8 + count * 10), count, fibers}
}

const pass = `#version 300 es
precision highp float;
uniform vec2 aspect;
uniform mat3 view;
uniform float pixels, detail, reveal, tint;
uniform highp int mode;
`
const vertexShader = pass + `
layout(location=0) in vec3 coord;
layout(location=1) in vec3 slope;
layout(location=2) in float ao;
out vec3 p, n;
out float occ, seed;
float hash(float x) {return fract((x + .16) * fract(x*.1031));}
void main(){
    float id = float(gl_VertexID);
    float rnd = hash(id);
    p = coord;
    n = view * slope;
    occ = ao;
    seed = rnd;
    vec3 v = view * p;
    if (mode > 0) {
        if (mode==2) {
            gl_Position = vec4(0.,0.,0.,1.);
            gl_PointSize = 90. * pixels;
            return;
        }
        float turn = smoothstep(.15, .91, reveal);
        if (reveal < .91) {
            float burst = smoothstep(.12, .48, reveal) * (1. - smoothstep(.48, .91, reveal));
            float speed = hash(id + 15.);
            float angle = mod(id,5.)*1.25664 + speed*2.36 + turn*2.74 + rnd*.46 + p.y*.4;
            v = v * turn + vec3(cos(angle), sin(angle), 0.) * burst * speed * .6;
        }
        gl_PointSize = max(1., (0.54 + pow(rnd, 5.) * 1.72) * pixels * (2.0 - smoothstep(.38,.76,reveal)));
        v.z += .007;
    }
    gl_Position = vec4(v.xy * aspect, -.49*v.z, 1.);
}
`
const fragmentShader = pass + `
uniform sampler2D neurites;
in vec3 p, n;
in float occ, seed;
out vec4 frag;
float filament(float v, float w) {
   float fw = max(.0001, fwidth(v));
   return (1. - smoothstep(.0, fw * w, abs(fract(v) - .5))) * (1. - smoothstep(.35,.9,fw));
}
void main(){
    if(mode==2) {
        float r = length(gl_PointCoord-.5);
        float energy = 1. - smoothstep(.12,.4,reveal);
        float heat = (1.-smoothstep(.064,.071,r)) + .45 * exp(-r*11.);
        frag = vec4(1.,.38,.08,1.) * heat * energy;
        return;
    }
    vec3 N = normalize(n);
    float facing = abs(N.z);
    float edge = pow(max(0.,1. - facing), 2.);
    float light = max(0., dot(N, vec3(-.47,.67,.57)));
    float side = p.x - .44 * p.y + .24 * sin(5.*p.z-3.*p.y);
    float x = smoothstep(-.85,.73,side);
    vec3 ice = vec3(.05,.82,1.);
    vec3 blue = vec3(.14,.37,1.);
    vec3 purple = vec3(.65,.23,1.);
    vec3 accent = vec3(1.,.30,.08);
    if(tint > 1.5) {ice = vec3(1.,.47,.15); blue = vec3(1.,.14,.16);}
    else if(tint > .5) {ice = vec3(.20,.59,1.); blue = purple; purple = vec3(.88,.28,.92);}
    vec3 c = mix(mix(ice,blue,smoothstep(.0,.75,x)),purple,smoothstep(.46,1.,x));
    float ambient = smoothstep(.0,.84,occ);
    vec3 rgb;
    float alpha;
    if(mode == 0) {
        float flow = .06*sin(8.*p.x-4.*p.y)+.035*sin(10.*p.z+7.*p.y);
        float lines = filament((.96*p.y + .47*p.z + flow)*49.,.93);
        float ridge = filament((p.z + flow*.4)*32.,.88);
        float strength = (.045 + .23*light + .95*edge + lines*.54 + ridge*.32) * (.19 + ambient*.81);
        rgb = c * strength * .9 + vec3(.025,.042,.16) * (.25 + ambient);
        rgb += edge * ambient * vec3(.28,.27,.30);
        vec2 st = vec2(p.x + .25*p.z, .52*p.z - p.y);
        float fibers = texture(neurites, st * vec2(2.32,3.31) + vec2(.76,.04)).r;
        float tail = texture(neurites, st.yx*vec2(1.6,-2.94)+vec2(.35,.64)).g;
        rgb += (c+vec3(.13,.14,.19)) * max(0., fibers + tail*.64 - .16) * (.05+.24*ambient);
        alpha = .62;
    } else {
        vec2 q = gl_PointCoord - vec2(.5);
        float spot = 1. - smoothstep(.17,.5,length(q));
        float lum = (.41 + seed*.88) * (.42 + .65 * ambient);
        if (seed > .963) c = accent * 1.64;
        rgb = (c + vec3(.11,.15,.23)) * lum * spot * (.25+facing*.96);
        float split = smoothstep(.24,.62,reveal+seed*.10);
        rgb = mix(accent * spot, rgb, split);
        alpha = spot;
    }
    rgb *= detail;
    frag = vec4(rgb,max(max(max(rgb.x,rgb.y),rgb.z),alpha));
}
`

function program(gl, vertex, fragment) {
  const p = gl.createProgram()
  for (const [type, code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
    gl.attachShader(p, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
  const uniforms = {}
  for(let i=0; i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(p,i).name
    uniforms[name] = gl.getUniformLocation(p,name)
  }
  return {p,uniforms}
}

// The glow is a blur of the actual rendered surface, composited on a
// transparent canvas. Both blur targets use a fraction of the main resolution.
const screenVertex = `#version 300 es
out vec2 uv;
void main(){
    uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    gl_Position = vec4(uv * 2. - 1., 0., 1.);
}
`
const composite = `#version 300 es
precision highp float;
uniform sampler2D surface, halo;
uniform vec2 delta;
uniform int stage;
in vec2 uv;
out vec4 frag;
void main(){
    vec4 src = texture(surface, uv);
    if(stage==2){
        vec3 glow = texture(halo, uv).rgb;
        vec3 result = src.rgb + glow*.67;
        float brightness = max(result.r,max(result.g,result.b));
        frag = vec4(result / (1. + max(0.,brightness-1.)*.45), max(src.a, brightness));
    }else{
        vec3 c = src.rgb * .123;
        for(int i=1; i<=6; i++) {
            float f = float(i);
            vec2 stepSize = delta * (f * 1.85 - .45);
            float weight = .123 * exp(-f*f*.067);
            c += weight*(texture(surface,uv+stepSize).rgb + texture(surface,uv-stepSize).rgb);
        }
        frag = vec4(c,1.);
    }
}
`

// Interactive lights are rendered from the same projected coordinates as
// pointer hit tests. Paths and travelling highlights are a separate draw call.
const agentVertex = `#version 300 es
precision highp float;
uniform vec2 screen;
uniform float dpr;
layout(location=0) in vec3 point;
layout(location=1) in vec4 color;
layout(location=2) in float state;
out vec4 rgba;
out float kind;
void main() {
    vec2 xy = point.xy / screen * 2. - 1.;
    gl_Position = vec4(xy.x, -xy.y, 0., 1.);
    gl_PointSize = max(1., point.z * dpr);
    rgba = color;
    kind = state;
}
`
const agentFragment = `#version 300 es
precision highp float;
in vec4 rgba;
in float kind;
out vec4 frag;
void main() {
    if(kind < 0.) {
        frag = vec4(rgba.rgb*rgba.a,rgba.a);
        return;
    }
    float r = length(gl_PointCoord-.5);
    float halo = exp(-8.6*r);
    float core = 1. - smoothstep(.084,.111,r);
    float outline = 1. - smoothstep(.124,.164,r);
    float ring = 0.;
    if(kind>1.5) ring = 1. - smoothstep(.006,.027,abs(r-.251));
    vec3 c = mix(rgba.rgb*.014,rgba.rgb,core);
    c += vec3(.9)*(1.-smoothstep(.007,.056,r))*min(1.,kind);
    float intensity = rgba.a;
    vec3 glow = halo * (kind>0.?1.06:.25) * smoothstep(.038,.12,r) * rgba.rgb;
    vec3 rgb = mix(c*outline+glow,vec3(1.),ring);
    float a = max(outline,ring);
    frag = vec4(rgb * intensity,max(a,halo)*intensity);
}
`
const colors = Object.fromEntries(Object.entries(palette).map(([k,v])=>[k,
  [1,3,5].map(i => parseInt(v.slice(i,i+2),16)/255)
]))

class Hologram {
  constructor(gl, model) {
    this.gl = gl
    this.model = model
    this.markers = program(gl, agentVertex, agentFragment)
    this.agentVAO = gl.createVertexArray()
    this.agentBuffer = gl.createBuffer()
    gl.bindVertexArray(this.agentVAO)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.agentBuffer)
    for (const [i,size,offset] of [[0,3,0],[1,4,12],[2,1,28]]) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,size,gl.FLOAT,false,32,offset)
    }
    this.mesh = program(gl, vertexShader, fragmentShader)
    this.screen = program(gl, screenVertex, composite)
    this.neurites = gl.createTexture()
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.neurites)
    for(const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D,axis,gl.MIRRORED_REPEAT)
    if (model.fibers.naturalWidth) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,model.fibers)
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.activeTexture(gl.TEXTURE0)
    this.depth = gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER,this.depth)
    this.buffers = Array.from({length:3}, () => {
      const fb = gl.createFramebuffer(), tex = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, tex)
      for(const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      return {fb, tex}
    })
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffers[0].fb)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    this.tri = gl.createBuffer()
    this.attr = gl.createBuffer()
    this.geometry = gl.createVertexArray()
    gl.bindVertexArray(this.geometry)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.tri)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.faces, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.attr)
    gl.bufferData(gl.ARRAY_BUFFER, model.attributes, gl.STATIC_DRAW)
    for (const [i, size, offset] of [[0,3,0],[1,3,12],[2,1,24]]) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 28, offset)
    }
  }
  drawAgents(b,t) {
    if (!b.nodes.length) return
    const {gl, markers} = this
    gl.useProgram(markers.p)
    gl.bindVertexArray(this.agentVAO)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    gl.uniform2f(markers.uniforms.screen, b.width,b.height)
    gl.uniform1f(markers.uniforms.dpr, b.ratio)
    const count = b.nodes.length + 24 * b.links.length
    if (!this.overlays || this.overlays.length < count * 8)
      this.overlays = new Float32Array((count + 256) * 8)
    const data = this.overlays
    let j = 0
    const point = (x, y, size, color, strength, kind) => {
      data[j++] = x; data[j++] = y; data[j++] = size
      data[j++] = color[0]; data[j++] = color[1]; data[j++] = color[2]
      data[j++] = strength; data[j++] = kind
    }
    for(const {a, b:end, lit, bend, pulse} of b.links) {
      const dx = end.x - a.x, dy = end.y - a.y
      const c = lit ? [1,.68,.32] : [.42,.89,1]
      let x = a.x, y = a.y, f = 0
      const power = lit ? .88 : b.links.length < 60 ? .53 : .27
      for(let i=1;i<=12;i++){
        const p = i/12, bulge = 4*p*(1-p)*bend
        const next = Math.max(0, 1 - Math.abs(pulse-p) * 7)
        point(x,y,1,c,power + f * .6,-1)
        x = a.x + dx*p - bulge*dy
        y = a.y + dy*p + bulge*dx
        point(x,y,1,c,power + next * .6,-1)
        f = next
      }
    }
    const lines = j/8
    for (const n of b.nodes)
      point(n.x,n.y,n.size,colors[n.status],n.strength,n.selected?2:n.dim?0:1)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.agentBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, j)
    if(lines) gl.drawArrays(gl.LINES,0,lines)
    gl.drawArrays(gl.POINTS,lines,b.nodes.length)
    gl.disable(gl.BLEND)
  }
  dispose() {
    const {gl} = this
    gl.bindVertexArray(null)
    for(const p of [this.mesh,this.screen,this.markers]) gl.deleteProgram(p.p)
    for(const b of [this.tri,this.attr,this.agentBuffer]) gl.deleteBuffer(b)
    for(const a of [this.agentVAO,this.geometry]) gl.deleteVertexArray(a)
    for(const {fb,tex} of this.buffers) {
      gl.deleteTexture(tex)
      gl.deleteFramebuffer(fb)
    }
    gl.deleteTexture(this.neurites)
    gl.deleteRenderbuffer(this.depth)
  }
  resize(w, h) {
    const {gl, buffers, depth} = this
    gl.activeTexture(gl.TEXTURE0)
    this.width = w
    this.height = h
    this.smallW = Math.max(1, w >> 2)
    this.smallH = Math.max(1, h >> 2)
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h)
    for(let i=0;i<3;i++){
      gl.bindTexture(gl.TEXTURE_2D,buffers[i].tex)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,i?this.smallW:w,i?this.smallH:h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    }
  }
  resolve(ratio, dirty) {
    const {gl, screen, buffers, width, height, smallW, smallH} = this
    gl.disable(gl.BLEND)
    gl.useProgram(screen.p)
    gl.bindVertexArray(null)
    gl.uniform1i(screen.uniforms.surface,0)
    gl.uniform1i(screen.uniforms.halo,1)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE0)
    for(let i=dirty?0:2;i<3;i++){
      gl.bindFramebuffer(gl.FRAMEBUFFER,i<2?buffers[i+1].fb:null)
      gl.viewport(0,0,i<2?smallW:width,i<2?smallH:height)
      gl.uniform1i(screen.uniforms.stage,i)
      gl.uniform2f(screen.uniforms.delta, i===0?ratio*2/width:0, i===1?ratio*2/height:0)
      gl.bindTexture(gl.TEXTURE_2D,buffers[i%2].tex)
      if(i===2) {
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D,buffers[2].tex)
        gl.activeTexture(gl.TEXTURE0)
      }
      gl.drawArrays(gl.TRIANGLES,0,3)
    }
  }
  draw(b, reveal, t) {
    const {gl, model, mesh} = this
    const u = key => mesh.uniforms[key]
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
    if (w!==this.width || h!==this.height) this.resize(w,h)
    const key = b.viewKey
    if(key === this.key) {
      this.resolve(b.ratio, false)
      this.drawAgents(b, t)
      return
    }
    this.key = key
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.buffers[0].fb)
    gl.viewport(0, 0, w, h)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.useProgram(mesh.p)
    gl.uniform1i(u('neurites'),2)
    gl.bindVertexArray(this.geometry)
    gl.uniformMatrix3fv(u('view'), false, b.matrix)
    gl.uniform2f(u('aspect'), b.scale*2/b.width, b.scale*2/b.height)
    gl.uniform1f(u('pixels'), b.ratio * clamp(b.scale / 225, .87, 1.25))
    gl.uniform1f(u('reveal'), reveal)
    gl.uniform1f(u('tint'), b.options.color==='orange'?2:b.options.color==='violet'?1:0)
    gl.uniform1f(u('detail'), b.light * ease((reveal-.59)/.31))
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.uniform1i(u('mode'),0)
    if (reveal > .62) gl.drawElements(gl.TRIANGLES, model.faces.length, gl.UNSIGNED_SHORT, 0)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.uniform1i(u('mode'),1)
    const blend = ease((reveal-.60)/.24)
    gl.depthMask(false)
    const count = Math.floor(model.count * (.032 + .968 * ease((reveal-.36)/.57)))
    gl.uniform1f(u('detail'), b.light * ease((reveal-.115)/.12) * (reveal<=.62 ? 1 : blend))
    if (reveal > .115) gl.drawArrays(gl.POINTS, 0, count)
    gl.depthMask(true)
    gl.disable(gl.DEPTH_TEST)
    if (reveal < .4) {
      gl.uniform1i(u('mode'),2)
      gl.drawArrays(gl.POINTS,0,1)
    }
    if (reveal > .62 && !b.options.saver) {
      gl.uniform1f(u('detail'), b.light*(1-.76*blend))
      gl.drawArrays(gl.POINTS, 0, count)
    }
    this.resolve(b.ratio, true)
    if(reveal===1)this.drawAgents(b, t)
  }
}


// The first 500 mesh vertices use farthest-point ordering, so each task
// retains its place when the user filters the display or new results arrive.
function graph(agents, selectedId, filter, previous, now) {
  const nodes = [], links = [], latest = new Map(), seen = new Map()
  for (const [index, agent] of agents.entries()) {
    if (index >= 500) break
    const {id, type} = agent
    const status = Object.hasOwn(palette,agent.status) ? agent.status : 'queued'
    const before = previous.get(id)
    const changed = before?.status === status ? before.changed : before ? now : -Infinity
    const active = status==='researching' || status==='analysing'
    const dim = status==='queued' || status==='skipped'
    const n = {index,id,type,status,changed,active,dim,selected:id===selectedId}
    latest.set(id,n)
    if(filter && filter!=='all' && filter!==type) continue
    nodes.push(n)
    if(dim || !agent.sourceIds?.length) continue
    // A sparse chain per source avoids a quadratic tangle when many workers
    // review one paper. An edge requires the exact same source ID on both ends.
    const prior = new Set()
    for(const source of agent.sourceIds) {
      const p = seen.get(source)
      if (p && p!==n && prior.size<2) prior.add(p)
      seen.set(source,n)
    }
    for (const a of prior) {
      links.push({a,b:n,bend:(index%2?-1:1)*(.06+.025*(index%4)),lit:a.selected||n.selected})
    }
  }
  links.sort((a,b)=>Number(b.lit)-Number(a.lit))
  return {nodes,links:links.slice(0,240), latest}
}

export class Brain {
  constructor(canvas, {onSelect = ()=>{}, onError = console.error} = {}) {
    this.canvas = canvas
    this.onSelect = onSelect
    this.onError = onError
    this.motion = matchMedia('(prefers-reduced-motion: reduce)')
    this.options = {quality:'balanced', color:'cyan', filter:'', saver:false}
    this.nodes = []
    this.links = []
    this.latest = new Map()
    this.pointers = new Map()
    this.matrix = new Float32Array(9)
    this.controller = new AbortController()
    this.visible = true
    this.reset()
    this.installControls()
    this.ready = (shape ||= loadModel()).then(model=>{
      if(this.dead) return false
      this.model = model
      const gl = canvas.getContext('webgl2',{alpha:true,antialias:false,powerPreference:'low-power'})
      this.renderer = gl ? new Hologram(gl,model) : new PointCloud(canvas,model)
      this.draw(performance.now())
      return true
    }).catch(error=>{
      shape = undefined
      if(!this.dead) this.onError(error)
      return false
    })
    this.observer = new ResizeObserver(()=>this.request())
    this.observer.observe(canvas)
    this.intersection = new IntersectionObserver(([entry])=>{
      this.visible = entry.isIntersecting
      this.request()
    })
    this.intersection.observe(canvas)
  }
  update(agents, selectedId, options={}) {
    Object.assign(this.options,options)
    if(this.reduced) {
      this.start = 0
      this.vx = this.vy = 0
    }
    Object.assign(this,graph(agents,selectedId,this.options.filter,this.latest,performance.now()))
    this.request()
  }
  zoomBy(factor) {
    this.zoom = clamp(this.zoom * factor,.55,3.4)
    this.request()
  }
  reset() {
    this.yaw = .44
    this.pitch = .20
    this.zoom = 1
    this.vx = this.vy = 0
    this.request()
  }
  intro(duration=1400) {
    if(this.motion.matches || this.options.saver) return
    this.start = performance.now()
    this.duration = Math.max(1,duration)
    this.request()
  }
  skipIntro() {
    this.start = 0
    this.request()
  }
  destroy() {
    this.dead = true
    this.controller.abort()
    cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    this.intersection.disconnect()
    this.renderer?.dispose()
    this.renderer = null
  }
  get reduced() {
    return this.motion.matches || this.options.saver
  }
  request() {
    if(this.raf || !this.renderer || !this.visible || this.dead || document.hidden || this.lost) return
    this.raf = requestAnimationFrame(time=>{
      this.raf = 0
      if(!this.visible || document.hidden || this.lost || !this.renderer) return
      // Limit unattended animation to 30 Hz (20 Hz in low quality).
      const interval = this.pointers.size || this.options.quality==='high' ? 15 :
        this.options.quality==='low' ? 48 : 31
      if(time-this.lastTime<interval) return this.request()
      this.draw(time)
    })
  }
  project(t) {
    const {nodes,links,matrix:m,model:{attributes:v},width,height,scale} = this
    const reduced = this.reduced
    let live = false
    const size = clamp(Math.sqrt(width * height) / 440, .82, 1.18) * clamp(Math.sqrt(this.zoom), .8, 1.26)
    const dense = nodes.length > 200
    for (const n of nodes) {
      const j = n.index * 7
      const x=v[j], y=v[j+1], z=v[j+2]
      n.x = width*.5 + scale*(m[0]*x + m[3]*y + m[6]*z)
      n.y = height*.5 - scale*(m[1]*x + m[4]*y + m[7]*z)
      n.depth = m[2]*x + m[5]*y + m[8]*z
      const flash = reduced || n.dim ? 0 : 1 - ease((t-n.changed)/900)
      if(n.active || flash>0) live = true
      const pulse = !reduced && n.active ? Math.sin(t*.005+n.index*2.6)*.11 : 0
      const base = (n.active?45:n.dim?28:35)*(dense?.68:1)
      n.size = n.selected ? 57 : base * size * (1 + pulse + flash*.32)
      n.strength = n.selected || n.active ? 1 : clamp(.84 + n.depth*.23 + flash,.61,1)
    }
    nodes.sort((a,b)=>Number(a.selected)-Number(b.selected)||Number(b.dim)-Number(a.dim)||a.depth-b.depth)
    for (const link of links) {
      const {a,b} = link
      const recent = t - Math.max(a.changed,b.changed)
      const active = a.active || b.active
      link.pulse = reduced ? -1 : active ? (t/950+b.index*.121)%1 : recent/800
      if(recent<850) live = true
    }
    return live
  }
  draw(t) {
    const {canvas,options} = this
    const width = this.width = canvas.clientWidth, height = this.height = canvas.clientHeight
    if (!width || !height) return
    const low = options.saver || options.quality==='low'
    const high = options.quality==='high'
    const dt = clamp(t-(this.lastTime||t),0,48)
    const moving = !this.reduced && !this.pointers.size && Math.abs(this.vx)+Math.abs(this.vy)>.00008
    if(moving){
      this.yaw += this.vx*dt
      this.pitch += this.vy*dt
      this.vx *= Math.exp(-dt/180)
      this.vy *= Math.exp(-dt/180)
    }
    const a = !this.start || this.reduced ? 1 : clamp((t-this.start)/this.duration,0,1)
    this.lastTime = t
    this.ratio = Math.min(Math.max(devicePixelRatio, low?1:1.5),low?1.25:high?3:2, Math.sqrt(2e6/(width*height)))
    if(canvas.width!==Math.round(width*this.ratio)||canvas.height!==Math.round(height*this.ratio)){
      canvas.width = Math.round(width*this.ratio)
      canvas.height = Math.round(height*this.ratio)
    }
    this.scale = Math.min(.452*width,.54*height/(1+.2*Math.sin(this.pitch)**2)) * this.zoom
    this.light = this.latest.size ? .62 : 1
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), u = Math.cos(this.pitch), v = Math.sin(this.pitch)
    this.matrix.set([c,-s*v,s*u,0,u,v,-s,-c*v,c*u])
    this.viewKey = [width,height,this.yaw,this.pitch,this.zoom,this.ratio,options.color,options.saver,this.light,a].join('|')
    const live = this.project(t)
    this.renderer.draw(this,a,t)
    if(a<1 || moving || (live && !this.reduced)) this.request()
  }
  hit(event) {
    const rect = this.canvas.getBoundingClientRect()
    const x = (event.clientX-rect.left)*this.width/rect.width
    const y = (event.clientY-rect.top)*this.height/rect.height
    let best = event.pointerType==='touch' ? 22 : 13, target
    for(const n of this.nodes) {
      const d = Math.hypot(n.x-x, n.y-y)
      if(d<=best) {target=n;best=d}
    }
    return target
  }
  installControls() {
    const {canvas, pointers:p} = this
    canvas.style.touchAction = 'none'
    canvas.style.cursor = 'grab'
    const on = (el, name, fn) => el.addEventListener(name, fn, {signal:this.controller.signal})
    const distance = () => {
      const [a,b] = p.values()
      return Math.max(2,Math.hypot(a.x-b.x,a.y-b.y))
    }
    on(canvas,'pointerdown',e=>{
      if(e.button!==0) return
      this.skipIntro()
      canvas.setPointerCapture(e.pointerId)
      canvas.style.cursor='grabbing'
      p.set(e.pointerId,{x:e.clientX,y:e.clientY,time:e.timeStamp})
      this.vx=this.vy=0
      this.moved=p.size>1
      this.drag=0
    })
    on(canvas,'pointermove',e=>{
      const last = p.get(e.pointerId)
      if(!last){
        if (!p.size) canvas.style.cursor=this.hit(e)?'pointer':'grab'
        return
      }
      const dx=e.clientX-last.x, dy=e.clientY-last.y
      const dt=Math.max(8,e.timeStamp-last.time), d=p.size>1?distance():1
      p.set(e.pointerId,{x:e.clientX,y:e.clientY,time:e.timeStamp})
      this.drag+=Math.hypot(dx,dy)
      if(this.drag>5) this.moved=true
      if(p.size===2) this.zoomBy(distance()/d)
      if(p.size!==1||!this.moved) return
      const speed = 2.1/Math.max(110,this.scale)
      this.yaw -= speed*dx
      this.pitch += speed*dy
      this.vx=clamp(-speed*dx/dt,-.006,.006)
      this.vy=clamp(speed*dy/dt,-.006,.006)
      this.request()
    })
    const release = e=>{
      const last = p.get(e.pointerId)
      if(!last)return
      p.delete(e.pointerId)
      if(!p.size)canvas.style.cursor='grab'
      if(e.type!=='pointerup'||e.timeStamp-last.time>75) this.vx=this.vy=0
      if(!this.moved && e.type==='pointerup' && !p.size) {
        const target=this.hit(e)
        if(target)this.onSelect(target.id)
      }
      this.request()
    }
    for(const name of ['pointerup','pointercancel','lostpointercapture']) on(canvas,name,release)
    on(canvas,'wheel',e=>{
      if(!e.ctrlKey && !e.metaKey && document.activeElement!==canvas) return
      e.preventDefault()
      this.zoomBy(Math.exp(-e.deltaY*.003))
    })
    on(canvas,'keydown',e=>{
      const actions = {
        '+':()=>this.zoomBy(1.15),'=':()=>this.zoomBy(1.15),'-':()=>this.zoomBy(1/1.15),
        Home:()=>this.reset(),ArrowLeft:()=>this.yaw+=.16,ArrowRight:()=>this.yaw-=.16,
        ArrowUp:()=>this.pitch-=.16,ArrowDown:()=>this.pitch+=.16
      }
      if(Object.hasOwn(actions,e.key)){e.preventDefault();actions[e.key]();this.request()}
    })
    on(canvas,'webglcontextlost',e=>{e.preventDefault();this.lost=true})
    on(canvas,'webglcontextrestored',()=>{
      try{
        this.renderer = new Hologram(canvas.getContext('webgl2'),this.model)
        this.lost=false
        this.request()
      }catch(error){ this.onError(error) }
    })
    on(document,'visibilitychange',()=>this.request())
    on(this.motion,'change',()=>{
      if(this.motion.matches) {
        this.start = 0
        this.vx = this.vy = 0
      }
      this.request()
    })
  }
}

// For WebKit with GPU access disabled. Cache a projected, lit wireframe until
// the camera changes. Agent positions, colours, links and controls are shared.
class PointCloud {
  constructor(canvas,model) {
    this.ctx = canvas.getContext('2d')
    if(!this.ctx) throw new Error('Canvas graphics unavailable')
    this.model = model
    this.surface = document.createElement('canvas')
    this.xy = new Float32Array(model.count * 3)
  }
  project(b, reveal) {
    const {surface, model:{attributes:v,faces,count}, xy} = this
    const {width:w, height:h, matrix:m, ratio, scale, options} = b
    surface.width = b.canvas.width
    surface.height = b.canvas.height
    const g = surface.getContext('2d')
    g.setTransform(ratio,0,0,ratio,w*.5*ratio,h*.5*ratio)
    const grad = g.createLinearGradient(-scale*.87,-scale*.5,scale*.87,scale*.5)
    const tints = options.color==='orange'?['#ffca69','#ff594d','#943cff']:
      options.color==='violet'?['#51acff','#8b47fc','#f244cf']:['#28e7ff','#2962ff','#ae50ff']
    tints.forEach((c,i)=>grad.addColorStop(i/2,c))
    const turn = ease((reveal-.14)/.72)
    const burst = ease((reveal-.13)/.36)*(1-ease((reveal-.46)/.42))*.56*scale
    for (let j=0,k=0; j<count*7; j+=7,k+=3) {
      const x=v[j], y=v[j+1], z=v[j+2]
      const nz=m[2]*v[j+3] + m[5]*v[j+4] + m[8]*v[j+5]
      const depth = m[2]*x + m[5]*y + m[8]*z
      xy[k] = (m[0]*x + m[3]*y + m[6]*z)*scale*turn
      xy[k+1] = -(m[1]*x + m[4]*y + m[7]*z)*scale*turn
      xy[k+2] = clamp((.03+v[j+6])*(.45+depth*.82)*(.84+nz*.28 - v[j+3]*.27+v[j+4]*.31),0,1)
      if (burst) {
        const d = burst*(Math.sin(j*1.24)+1)*.5
        xy[k] += d*Math.cos(j+turn)
        xy[k+1] += d*Math.sin(j+turn)
      }
    }
    g.globalCompositeOperation='lighter'
    g.lineWidth=.75
    g.strokeStyle=grad
    if(reveal>.64){
      for(let band=0;band<4;band++){
        g.globalAlpha=(.069+.086*band)*ease((reveal-.64)/.3)*b.light
        g.beginPath()
        for(let j=0;j<faces.length;j+=3) {
          const a=faces[j]*3, d=faces[j+1]*3, e=faces[j+2]*3
          if(xy[a+2]<.015 || Math.min(3,Math.floor(xy[a+2]*6))!==band) continue
          g.moveTo(xy[a],xy[a+1])
          g.lineTo(xy[d],xy[d+1])
          g.lineTo(xy[e],xy[e+1])
        }
        g.stroke()
      }
    }
    g.fillStyle = turn<.44 ? '#ff792f':grad
    if(reveal>.12) {
      const step = reveal<.52?15:3
      for(let i=0;i<xy.length;i+=step){
        const a=xy[i+2]
        if (a<.025) continue
        g.globalAlpha=clamp((.2+a)*b.light,0,1)
        const size = (i%97===0 ? 1.85 : 1.12)*clamp(scale/220,.9,1.3)
        g.fillRect(xy[i],xy[i+1],size,size)
      }
    }
    if(reveal>.72 && 'filter' in g && !options.saver) {
      g.save()
      g.setTransform(1,0,0,1,0,0)
      g.globalAlpha=.72
      g.filter='blur(4px)'
      g.drawImage(surface,0,0)
      g.restore()
    }
    if(reveal<.31){
      g.globalAlpha=1-ease((reveal-.15)/.16)
      g.shadowColor='#ff732b'
      g.shadowBlur=18
      g.beginPath()
      g.arc(0,0,6,0,2*Math.PI)
      g.fill()
    }
  }
  draw(b, reveal) {
    const {ctx:g,surface} = this
    if (b.viewKey!==this.key) {
      this.project(b,reveal)
      this.key=b.viewKey
    }
    g.setTransform(1,0,0,1,0,0)
    g.clearRect(0,0,surface.width,surface.height)
    g.drawImage(surface,0,0)
    if(reveal<1) return
    const circle = (x,y,r) => { g.beginPath();g.arc(x,y,r,0,2*Math.PI) }
    g.setTransform(b.ratio,0,0,b.ratio,0,0)
    for(const {a,b:end,bend,lit,pulse} of b.links) {
      const dx=end.x-a.x,dy=end.y-a.y
      g.strokeStyle=lit?'#ffa34c':'#75caff77'
      g.lineWidth=lit?1.3:.6
      g.beginPath()
      g.moveTo(a.x,a.y)
      g.quadraticCurveTo(a.x+dx*.5-dy*2*bend,a.y+dy*.5+dx*2*bend,end.x,end.y)
      g.stroke()
      if(pulse>0 && pulse<1) {
        const bulge = 4*pulse*(1-pulse)*bend
        circle(a.x+dx*pulse-dy*bulge,a.y+dy*pulse+dx*bulge,1.4)
        g.fillStyle='#cdf2ff'
        g.fill()
      }
    }
    for(const n of b.nodes) {
      const color=palette[n.status]
      g.shadowBlur=n.dim||b.nodes.length>200?0:5
      g.shadowColor=color
      g.fillStyle=color
      g.strokeStyle='#060d22'
      g.lineWidth=1.3
      circle(n.x,n.y,n.size*.112)
      g.stroke()
      g.fill()
      g.shadowBlur=0
      if(!n.dim){
        g.fillStyle='#e8faff'
        circle(n.x,n.y,n.size*.042)
        g.fill()
      }
      if(n.selected){
        g.strokeStyle='#fff'
        circle(n.x,n.y,13)
        g.stroke()
      }
    }
  }
  dispose(){this.surface.width=this.surface.height=1}
}
