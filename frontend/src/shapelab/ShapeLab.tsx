// 形状パラメータ・ラボ（画面全体）。他のアプリには <ShapeLab apiBase="/api/shape" /> で埋め込める。
// 画面: 上に手順（1 読み込む → 2 変えたい所を選ぶ → 3 範囲 → 4 作る）、左に 3D、右に今の手順の内容。
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import './shapelab.css'
import { ShapeApi, type MorphInfo } from './api'
import { buildDims } from './dims'
import { DoePanel } from './DoePanel'
import { FacePopup } from './FacePopup'
import { ParamCard } from './ParamCard'
import { LoadStep, RangeStep, type Step, StepBar } from './Steps'
import { describeFace, suggestionsFor } from './suggest'
import type { CheckResult, DoeSettings, MeshData, ModelInfo, Param, Project } from './types'
import { Dialog, Elapsed, Fold, focusOn, lostFocus } from './ui'
import { PALETTE, fmt, newParam } from './util'
import { Viewer } from './Viewer'

const DEFAULT_DOE: DoeSettings = { method: 'lhs', n: 20, seed: 0, levels: 3 }
const METHOD_LABEL: Record<string, string> = { none: '変形なし', offset: '精密（面オフセット）', boolean: '近似（押し出し/削り）', morph: 'メッシュ変形' }

/** 保存していない変更があるかの判定に使う（寸法と、作り方の設定） */
const cleanDoe = (d: DoeSettings): DoeSettings => ({ ...d, constraints: (d.constraints ?? []).map(c => c.trim()).filter(Boolean) })
const sigOf = (params: Param[], doe: DoeSettings) => JSON.stringify([params, cleanDoe(doe)])

export function ShapeLab({ apiBase = '/api/shape' }: { apiBase?: string }) {
  const api = useMemo(() => new ShapeApi(apiBase), [apiBase])
  const [meta, setMeta] = useState<{ kinds: Record<string, string>; doe_methods: Record<string, string>; data_dir: string } | null>(null)
  const [models, setModels] = useState<{ name: string }[]>([])
  const [projects, setProjects] = useState<{ name: string }[]>([])
  const [model, setModel] = useState('')
  const [info, setInfo] = useState<ModelInfo | null>(null)
  const [baseMesh, setBaseMesh] = useState<MeshData | null>(null)
  const [mesh, setMesh] = useState<MeshData | null>(null)
  const [morph, setMorph] = useState<MorphInfo | null>(null)
  const [morphErr, setMorphErr] = useState('')
  const [computing, setComputing] = useState(false)
  const [params, setParams] = useState<Param[]>([])
  const [values, setValues] = useState<Record<string, number>>({})
  const [checks, setChecks] = useState<Record<string, CheckResult>>({})
  const [doe, setDoe] = useState<DoeSettings>(DEFAULT_DOE)
  const [active, setActive] = useState<string | null>(null)
  const [pickMode, setPickMode] = useState<'faces' | 'ref' | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [popup, setPopup] = useState<{ face: number; at: { x: number; y: number } } | null>(null)
  const [ghost, setGhost] = useState(true)
  const [method, setMethod] = useState('auto')
  const [seg, setSeg] = useState(30)
  const [step, setStep] = useState<Step>(1)
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const [saved, setSaved] = useState({ name: '', sig: '' })          // 最後に保存・読み込みした設定
  const [saving, setSaving] = useState<{ name: string; err: string } | null>(null)
  const [replacing, setReplacing] = useState<File | null>(null)
  const [making, setMaking] = useState('')
  const [fit, setFit] = useState(0)
  const [listFace, setListFace] = useState('')
  const [loading, setLoading] = useState('')
  const centerRef = useRef<HTMLElement>(null)

  // 終わったことの知らせ。元に戻せるときは長めに出す。失敗は消えない表示（error）で出す
  const toastTimer = useRef<number | undefined>(undefined)
  const flash = (text: string, undo?: () => void) => {
    window.clearTimeout(toastTimer.current)
    setToast({ text, undo })
    toastTimer.current = window.setTimeout(() => setToast(null), undo ? 10000 : 4500)
  }
  const fail = (what: string, e: unknown) => setError(`${what}: ${(e as Error).message}`)

  const refreshLists = useCallback(() => {
    api.models().then(setModels).catch(() => {})
    api.projects().then(setProjects).catch(() => {})
  }, [api])
  const connect = useCallback(() => {
    api.meta().then(m => { setMeta(m); setOffline(false); refreshLists() }).catch(() => setOffline(true))
  }, [api, refreshLists])
  useEffect(connect, [connect])

  // キーボードで使う人のために、押したボタンが消えたときの行き先を決める（ほかの所にいるときは動かさない）
  const panelRef = useRef<HTMLElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const focusHeading = () => focusOn(panelRef.current?.querySelector<HTMLElement>('section:not([hidden]) h2'))
  useEffect(() => { if (model && !loading && lostFocus()) focusHeading() }, [step, model, loading])
  const wasUndo = useRef(false)
  useEffect(() => {
    if (!lostFocus()) { wasUndo.current = false; return }
    if (toast?.undo) { undoRef.current?.focus({ preventScroll: true }); wasUndo.current = true }
    else if (wasUndo.current) { focusHeading(); wasUndo.current = false }
  }, [toast])

  const isMesh = info?.model.type === 'mesh'
  const project = useCallback((): Project => ({
    version: 1, model, params, doe: cleanDoe(doe), ...(isMesh ? { seg_angle: seg } : {}),
  }), [model, params, doe, isMesh, seg])
  const dirty = !!model && sigOf(params, doe) !== saved.sig
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const openModel = useCallback(async (name: string, pj?: Project, segAngle?: number) => {
    const sa = segAngle ?? pj?.seg_angle ?? 30
    setLoading(/\.(stl|inp)$/i.test(name) ? '形状を読み込み、面を見分けています…（大きいメッシュは数十秒）' : '形状を読み込んでいます…')
    setMorphErr(''); setError('')
    try {
      const [inf, bm] = await Promise.all([api.info(name, sa), api.baseMesh(name, sa)])
      setModel(name); setInfo(inf); setBaseMesh(bm.mesh); setMesh(bm.mesh); setMorph(null); setSeg(sa)
      if (segAngle === undefined) {
        const ps = pj?.params ?? [], d = pj?.doe ?? DEFAULT_DOE
        setParams(ps); setDoe(d); setSaved({ name: '', sig: sigOf(ps, d) })
      }
      setValues({}); setActive(null); setPickMode(null); setPopup(null); setHover(null); setListFace('')
      setMethod(inf.methods[0] ?? 'auto')
      return true
    } catch (e) { fail(`${name} を開けませんでした`, e); return false }
    finally { setLoading('') }
  }, [api])

  /** 別の形状を開く前に呼ぶ。保存していない寸法があれば、元に戻す関数を返す */
  const keepWork = (): (() => void) | undefined => {
    if (!dirty || !params.length) return undefined
    const pj = project(), v = values, s = saved
    return async () => {
      setToast(null)
      if (await openModel(pj.model, pj)) { setValues(v); setSaved(s); setStep(2) }
    }
  }
  const opened = (text: string, undo?: () => void) => { setStep(2); flash(undo ? `${text}。前の寸法は保存していませんでした` : text, undo) }

  const resegment = async (angle: number) => {
    const old = seg, v = values
    if (!await openModel(model, undefined, angle)) return
    if (params.length) flash('面を見分け直しました。作った寸法の面がずれていないか確かめてください',
      async () => { setToast(null); if (await openModel(model, undefined, old)) setValues(v) })
    else flash('面を見分け直しました')
  }
  const loadModel = async (name: string) => {
    const undo = keepWork()
    if (await openModel(name)) opened('読み込みました。変えたい面をクリックしてください', undo)
  }
  const loadProject = async (name: string) => {
    const undo = keepWork()
    try {
      const pj = await api.project(name)
      if (await openModel(pj.model, pj)) { setSaved(x => ({ ...x, name })); opened(`「${name}」を開きました`, undo) }
    } catch (e) { fail(`「${name}」を開けませんでした`, e) }
  }
  const demo = async (kind: 'step' | 'stl' | 'fillet' = 'step') => {
    const undo = keepWork()
    setLoading(kind === 'fillet' ? 'デモの形状を作り、面を見分けています…（20 秒ほど）' : 'デモの形状を作っています…'); setError('')
    try {
      const r = await api.demo(kind)
      refreshLists()
      if (await openModel(r.name, r.data)) opened('デモの形状と、寸法の例を読み込みました', undo)
    } catch (e) { fail('デモの形状を作れませんでした', e); setLoading('') }
  }
  const upload = async (f: File, replace = false) => {
    if (!replace && models.some(m => m.name === f.name)) { setReplacing(f); return }
    setReplacing(null)
    const undo = f.name === model ? undefined : keepWork()
    setLoading(`${f.name} を読み込んでいます…（大きいメッシュは数十秒）`); setError('')
    try {
      const r = await api.upload(f)
      refreshLists()
      if (await openModel(r.name)) opened('読み込みました。変えたい面をクリックしてください', undo)
    } catch (e) { fail(`${f.name} を読み込めませんでした`, e); setLoading('') }
  }
  const save = async () => {
    const name = saving!.name.trim()
    try {
      await api.saveProject(name, project())
      setSaved({ name, sig: sigOf(params, doe) }); setSaving(null); refreshLists(); flash(`設定「${name}」を保存しました`)
    } catch (e) { setSaving({ name, err: (e as Error).message }) }
  }

  // 寸法の検証（元の値・エラー）
  useEffect(() => {
    if (!model) return
    const t = window.setTimeout(() => {
      api.check(model, params, seg).then(r => setChecks(Object.fromEntries(r.map(c => [c.id, c])))).catch(e => fail('寸法を確かめられませんでした', e))
    }, 120)
    return () => window.clearTimeout(t)
  }, [api, model, params, seg])

  // 変形（値が変わるたびに、少し待ってからサーバで計算）
  const abort = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!model || !info) return
    const ok = params.filter(p => !checks[p.id]?.error && checks[p.id])
    const vals = Object.fromEntries(Object.entries(values).filter(([k]) => ok.some(p => p.id === k)))
    // 計算中のものが後から届いて、戻した形を上書きしないように止める
    if (!Object.keys(vals).length) { abort.current?.abort(); abort.current = null; setComputing(false); setMesh(baseMesh); setMorph(null); setMorphErr(''); return }
    const t = window.setTimeout(async () => {
      abort.current?.abort()
      const ac = new AbortController()
      abort.current = ac
      setComputing(true)
      try {
        const r = await api.morph(model, ok, vals, method, seg, ac.signal)
        setMesh(r.mesh); setMorph(r.info); setMorphErr('')
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setMorphErr(String((e as Error).message))
      }
      if (abort.current === ac) setComputing(false)
    }, 150)
    return () => window.clearTimeout(t)
  }, [api, model, info, params, values, checks, method, baseMesh, seg])

  // 面の色: 寸法ごとの色。測る基準の面は薄く
  const faceColors = useMemo(() => {
    const m = new Map<number, string>()
    params.forEach((p, i) => {
      const c = PALETTE[i % PALETTE.length]
      if (p.ref_face != null && p.kind === 'distance' && (active === p.id || !active)) m.set(p.ref_face, mix(c, '#c3ccd6', 0.55))
      for (const f of p.faces) m.set(f.face, c)
    })
    if (popup && !m.has(popup.face)) m.set(popup.face, '#ffd84a')
    return m
  }, [params, active, popup])

  const dims = useMemo(() => (info ? buildDims(params, info.faces, checks, values) : []), [params, info, checks, values])

  const setValue = (id: string, v: number | undefined) =>
    setValues(vs => { const n = { ...vs }; if (v === undefined || isNaN(v)) delete n[id]; else n[id] = v; return n })
  const updateParam = (p: Param) => setParams(ps => ps.map(q => (q.id === p.id ? p : q)))
  const addParam = (p: Param) => {
    setParams(ps => [...ps, p]); setActive(p.id); setPopup(null)
    if (step !== 2) setStep(2)
    // 作った寸法のカードへ移る（候補の窓が閉じたあと）
    window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>('.sl-param.on input[type=range]')?.focus())
    flash('寸法を作りました。スライダーか、3D の ● をドラッグすると形が変わります')
  }
  const removeParam = (id: string) => {
    const at = params.findIndex(q => q.id === id), p = params[at], v = values[id]
    if (!p) return
    setParams(ps => ps.filter(q => q.id !== id)); setValue(id, undefined)
    if (active === id) { setActive(null); setPickMode(null) }
    flash(`「${p.name || p.key}」を外しました`, () => {
      setToast(null)
      setParams(ps => (ps.some(q => q.id === id) ? ps : [...ps.slice(0, at), p, ...ps.slice(at)])); setValue(id, v); setActive(id)
    })
  }
  const resetShape = () => {
    const v = values
    setValues({}); flash('元の形に戻しました', () => { setToast(null); setValues(v) })
  }
  const onPick = (face: number, at: { x: number; y: number }) => {
    if (loading) return
    const p = params.find(q => q.id === active)
    if (p && pickMode && info) {        // 詳細設定から「面を足す」「基準の面を選ぶ」を押しているとき
      if (pickMode === 'faces') {
        const has = p.faces.some(f => f.face === face)
        const next = { ...p, faces: has ? p.faces.filter(f => f.face !== face) : [...p.faces, { face, coef: 1 }] }
        if (!has && p.faces.length === 0) {
          const d = newParam(p.kind, info.faces, face, params.filter(q => q.id !== p.id))
          Object.assign(next, { ref_face: p.ref_face ?? d.ref_face, min: d.min, max: d.max, name: p.name || d.name })
        }
        updateParam(next)
      } else {
        updateParam({ ...p, ref_face: face }); setPickMode('faces')
      }
      return
    }
    if (step === 1 || step === 3 || step === 4) setStep(2)
    setPopup({ face, at })
  }

  const hasErrors = params.some(p => p.enabled !== false && checks[p.id]?.error)
  const hoverInfo = hover != null ? info?.faces[hover] : null
  const dv = morph && info ? (morph.mass.volume / info.mass.volume - 1) * 100 : null
  const suggestions = popup && info ? suggestionsFor(info.faces[popup.face], info.faces, params) : null
  const box = centerRef.current ? { w: centerRef.current.clientWidth, h: centerRef.current.clientHeight } : { w: 800, h: 600 }

  const nameTaken = !!saving && saving.name.trim() !== saved.name && projects.some(p => p.name === saving.name.trim())
  const drop = (e: DragEvent) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f && !loading) upload(f) }

  return (
    <div className="sl-root" onDragOver={e => e.preventDefault()} onDrop={drop}>
      <header className="sl-top">
        <div className="sl-brand">形状パラメータ・ラボ</div>
        <StepBar step={step} onStep={n => { setStep(n); setPickMode(null) }} making={making}
          enabled={n => n === 1 || (!!model && (n === 2 || params.length > 0))}
          done={n => (n === 1 && !!model) || (n === 2 && params.length > 0)} />
        {model && (
          <div className="sl-save">
            <span className="sl-sub">{dirty ? '! 未保存' : saved.name ? `✓ ${saved.name}` : ''}</span>
            <button className="sl-btn" disabled={!params.length} title={params.length ? '寸法と範囲を保存して、あとで続きから使えるようにします' : '寸法を作ると保存できます'}
              onClick={() => setSaving({ name: saved.name || model.replace(/\.[^.]+$/, ''), err: '' })}>設定を保存</button>
          </div>
        )}
      </header>

      <div className="sl-body">
        <main className="sl-center" ref={centerRef}>
          <Viewer mesh={mesh} ghost={ghost && morph ? baseMesh : null} faceColors={faceColors} hoverFace={hover}
            fitKey={`${model}/${fit}`} onPick={onPick} onMiss={() => setPopup(null)} onHover={setHover}
            dims={step === 1 ? [] : dims} activeDim={active}
            onDimDrag={(id, v) => setValue(id, v)} onDimSelect={id => { setActive(id); setPopup(null) }} />
          {!model && !loading && (
            <div className="sl-empty">
              <h1>1 つの形から、寸法違いの形をまとめて作る</h1>
              <p>形状を読み込み、変えたい所をクリックして寸法を作ります。範囲を決めると、学習や解析に使う形状をまとめて作れます。</p>
              <button className="sl-btn sl-primary" disabled={offline} onClick={() => demo('step')}>デモの形状で試す</button>
              <p className="sl-sub">自分のファイルは、この画面にドロップしてください。</p>
            </div>
          )}
          <div className="sl-hud">
            {offline && <div className="sl-note err sl-row" role="alert">× サーバーにつながりません。start.bat で起動しているか確かめてください。
              <button className="sl-btn sl-small" onClick={connect}>もう一度つなぐ</button></div>}
            {error && <div className="sl-note err sl-row" role="alert">× {error}
              <button className="sl-btn sl-small" onClick={() => setError('')}>閉じる</button></div>}
            {model && (
              <div className="sl-chipbar">
                <b>{model}</b>
                {info && <span>体積 {fmt((morph?.mass.volume ?? info.mass.volume) / 1000, 1)} cm³
                  {dv != null && Math.abs(dv) > 1e-6 && <span className="sl-delta">（{dv > 0 ? '+' : ''}{fmt(dv, 2)}%）</span>}</span>}
                {computing && <span className="sl-sub" role="status">● 計算しています…</span>}
                {Object.keys(values).length > 0 && <button className="sl-btn sl-small" onClick={resetShape}>元の形に戻す</button>}
              </div>
            )}
            {pickMode && <div className="sl-note sl-row" role="status">{pickMode === 'faces' ? '一緒に動かす面' : '測る基準の面'}をクリックしてください
              <button className="sl-btn sl-small" onClick={() => setPickMode(null)}>選び終える</button></div>}
            {morphErr && <div className="sl-note err" role="alert">× この寸法では形を作れません。今見えているのは、最後に作れた形です。
              寸法を元の値に近づけてください。<details><summary>詳しい情報</summary>{morphErr}</details></div>}
          </div>
          {suggestions && popup && (
            <FacePopup s={suggestions} at={popup.at} box={box} onChoose={addParam}
              onEdit={id => { setActive(id); setPopup(null) }} onClose={() => setPopup(null)} />
          )}
          {hoverInfo && !popup && <div className="sl-tip">{hoverInfo.label}</div>}
          {model && (
            <div className="sl-chipbar sl-viewtools">
              <button className="sl-btn sl-quiet sl-small" onClick={() => setFit(fit + 1)}>全体を見る</button>
              <label className="sl-check"><input type="checkbox" checked={ghost} onChange={e => setGhost(e.target.checked)} />元の形を赤い線で重ねる</label>
            </div>
          )}
          {loading && <div className="sl-loading" role="status">{loading} <Elapsed /></div>}
        </main>

        <aside ref={panelRef} className="sl-panel" aria-label="今の手順">
          {step === 1 && (
            <LoadStep models={models} projects={projects} model={model} info={info} busy={!!loading || offline}
              onUpload={upload} onOpen={loadModel} onProject={loadProject} onDemo={demo}
              seg={seg} onResegment={resegment} onNext={() => setStep(2)} />
          )}
          {step === 2 && model && (
            <section>
              <div className="sl-stepbody">
                <div className="sl-stack-s">
                  <h2>変えたい所を選びます</h2>
                  <p>3D の形の中で、<b>変えたい面をクリック</b>します（穴、ボス、上面、リブの側面など）。
                    {params.length > 0 && '矢印の先の ● をドラッグすると、形が変わります。'}</p>
                </div>
                {info && info.model.warnings.length > 0 && <div className="sl-note warn">! {info.model.warnings.join(' / ')}</div>}
                {params.map((p, i) => (
                  <ParamCard key={p.id} p={p} color={PALETTE[i % PALETTE.length]} check={checks[p.id]} value={values[p.id]}
                    faces={info?.faces ?? []} kinds={meta?.kinds ?? {}} active={active === p.id}
                    pickMode={active === p.id ? pickMode : null}
                    onSelect={() => { if (active !== p.id) { setActive(p.id); setPickMode(null) } }}
                    onChange={updateParam} onValue={v => setValue(p.id, v)}
                    onPick={m => { setActive(p.id); setPickMode(m) }} onDelete={() => removeParam(p.id)} />
                ))}
                {info && (
                  <Fold title="一覧から面を選ぶ" note="3D で選びにくいとき">
                    <label className="sl-field"><span className="sl-label">面</span>
                      <select className="sl-input" value={listFace} onChange={e => { setListFace(e.target.value); setHover(e.target.value === '' ? null : Number(e.target.value)) }}>
                        <option value="">選んでください</option>
                        {info.faces.map(f => <option key={f.id} value={f.id}>#{f.id} {describeFace(f)}{f.radius && f.fillet_r == null ? ` φ${fmt(2 * f.radius, 2)}` : ''}</option>)}
                      </select>
                      <span className="sl-sub">選んだ面は、3D の中で黄色くなります。</span>
                    </label>
                    <div className="sl-row"><button className="sl-btn" disabled={listFace === ''} onClick={() => onPick(Number(listFace), { x: box.w / 2 - 160, y: 80 })}>{pickMode ? 'この面を選ぶ' : 'この面の変え方を見る'}</button></div>
                  </Fold>
                )}
                {!isMesh && (
                  <Fold title="形の作り方" note={method === 'auto' ? '自動' : method === 'offset' ? '精密のみ' : '近似のみ'}>
                    <label className="sl-field"><span className="sl-label">方式</span>
                      <select className="sl-input" value={method} onChange={e => setMethod(e.target.value)}>
                        <option value="auto">自動（精密で作れなければ近似）</option>
                        <option value="offset">精密のみ</option>
                        <option value="boolean">近似のみ</option>
                      </select>
                      {morph && <span className="sl-sub">今の形: {METHOD_LABEL[morph.method]}（{fmt(morph.seconds, 2)} 秒）</span>}
                    </label>
                  </Fold>
                )}
                {isMesh && morph?.quality?.min_volume_ratio != null && (
                  <p className="sl-sub">要素のつぶれ具合: いちばん小さい体積比 {fmt(morph.quality.min_volume_ratio, 2)}
                    （1 が元のまま。0 に近いほどつぶれています）{!morph.full && '。大きなメッシュのため、操作中は表面だけ動かしています'}</p>
                )}
              </div>
              <div className="sl-foot">
                {!params.length ? <span className="sl-sub">面を選んで寸法を作ると、次へ進めます</span>
                  : hasErrors && <span className="sl-field-err">× の付いた寸法を直すか外すと、次へ進めます</span>}
                <div className="sl-row"><button className="sl-btn sl-primary" disabled={!params.length || hasErrors} onClick={() => { setStep(3); setPickMode(null) }}>次へ: 範囲を決める</button></div>
              </div>
            </section>
          )}
          {step === 3 && model && (
            <RangeStep api={api} model={model} seg={seg} morphMethod={method} params={params} checks={checks}
              doe={doe} onDoe={setDoe} onChange={updateParam} onNext={() => setStep(4)} />
          )}
          {model && meta && (
            <DoePanel hidden={step !== 4} api={api} model={model} params={params} doe={doe} methods={meta.doe_methods} morphMethod={method}
              seg={seg} formatsAvail={info?.formats ?? ['stl']} dataDir={meta.data_dir}
              hasErrors={hasErrors} onDoe={setDoe} project={project} onMaking={setMaking} onPreview={v => setValues({ ...v })} />
          )}
        </aside>
      </div>

      {toast && <div className="sl-toast" role="status">{toast.text}{toast.undo && <button ref={undoRef} onClick={toast.undo}>元に戻す</button>}</div>}
      {saving && (
        <Dialog title="設定を保存" action={nameTaken ? '上書き保存する' : '保存する'} disabled={!saving.name.trim()} onOk={save} onClose={() => setSaving(null)}>
          <label className="sl-field"><span className="sl-label">名前</span>
            <input className="sl-input" autoFocus value={saving.name} onFocus={e => e.target.select()} onChange={e => setSaving({ name: e.target.value, err: '' })} />
            <span className="sl-sub">寸法と範囲を保存します。「形状を読み込む」の「保存した設定から続ける」で開けます。</span>
          </label>
          {nameTaken && <div className="sl-note warn">! 「{saving.name.trim()}」は既にあります。保存すると、前の内容は残りません。</div>}
          {saving.err && <div className="sl-note err" role="alert">× 保存できませんでした: {saving.err}</div>}
        </Dialog>
      )}
      {replacing && (
        <Dialog danger title="同じ名前の形状があります" action="置き換えて読み込む" onOk={() => upload(replacing, true)} onClose={() => setReplacing(null)}>
          <p>「{replacing.name}」を置き換えます。前の形状は残りません。この形状で作った設定は、面がずれることがあります。両方残したいときは、ファイルの名前を変えてから読み込んでください。</p>
        </Dialog>
      )}
    </div>
  )
}

function mix(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  const x = p(a), y = p(b)
  return '#' + x.map((v, i) => Math.round(v * (1 - t) + y[i] * t).toString(16).padStart(2, '0')).join('')
}
