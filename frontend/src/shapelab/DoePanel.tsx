// 4 形状を作る: どの寸法の組み合わせで作るか（実験計画）と、まとめて作成。
// 作成中にほかの手順へ移っても進み具合と中止を失わないよう、この画面は隠すだけで消さない。
import { useEffect, useRef, useState } from 'react'
import type { ShapeApi } from './api'
import type { DoeSettings, GenRow, Job, Param, Project } from './types'
import { Dialog, Fold, NumInput, focusOn, lostFocus, useReveal } from './ui'
import { fmt, stamp } from './util'

const FORMAT_HINT: Record<string, string> = {
  stl: '表面の三角形（学習・ボクセル化用）', step: 'CAD 形状（解析にそのまま渡す用）', inp: '節点の座標だけ書き換えた解析メッシュ（要素・材料はそのまま）',
}
const METHOD_HINT: Record<string, string> = {
  lhs: '各寸法の範囲を作る数で等分し、どの区間も 1 回ずつ使います。少ない数で全体をまんべんなく試せます（おすすめ）。',
  random: '範囲の中から、でたらめに選びます。偏りが出やすい方法です。',
  grid: '各寸法を等間隔に区切り、全部の組み合わせを作ります。寸法が多いと、数が急に増えます。',
  oat: 'ほかの寸法を元の値に固定し、1 つだけ変えます。どの寸法が効くかを見るときに使います。',
}

interface Props {
  hidden: boolean
  api: ShapeApi
  model: string
  params: Param[]
  doe: DoeSettings
  methods: Record<string, string>
  morphMethod: string
  seg: number
  formatsAvail: string[]
  dataDir: string
  hasErrors: boolean
  onDoe: (d: DoeSettings) => void
  onPreview: (values: Record<string, number>) => void
  onMaking: (text: string) => void
  project: () => Project
}

export function DoePanel({ hidden, api, model, params, doe, methods, morphMethod, seg, formatsAvail, dataDir, hasErrors, onDoe, onPreview, onMaking, project }: Props) {
  const active = params.filter(p => p.enabled !== false)
  const [rows, setRows] = useState<Record<string, number>[]>([])
  const [sel, setSel] = useState<number | null>(null)
  const [axes, setAxes] = useState<[string, string]>(['', ''])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [outName, setOutName] = useState('')
  const [formats, setFormats] = useState<Record<string, boolean>>({ stl: true, step: true, inp: true })
  const [job, setJob] = useState<Job | null>(null)
  const [jobRows, setJobRows] = useState<GenRow[]>([])
  const [jobPath, setJobPath] = useState('')
  const [began, setBegan] = useState(0)
  const [lost, setLost] = useState(false)
  const [asking, setAsking] = useState(false)
  const [starting, setStarting] = useState(false)
  const [outputs, setOutputs] = useState<{ name: string; samples: number; path: string }[]>([])
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])
  // 保存先の名前は、いつも新しいものを入れておく（形状を替えたとき・作り終えたとき）
  const freshName = (used: string[]) => {
    const b = `${model.replace(/\.[^.]+$/, '')}_${stamp()}`
    let n = b
    for (let i = 2; used.includes(n); i++) n = `${b}_${i}`
    return n
  }
  useEffect(() => {
    let live = true
    setOutName(freshName(outputs.map(o => o.name)))
    api.outputs().then(o => { if (live) { setOutputs(o); setOutName(freshName(o.map(x => x.name))) } }).catch(() => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, model])
  // 寸法・範囲・選び方を変えたら、前に出した組み合わせは古いので消す
  const signature = JSON.stringify([model, seg, doe, params.map(({ name: _, ...r }) => r)])
  const sigRef = useRef(signature)
  sigRef.current = signature
  useEffect(() => {
    setRows([]); setSel(null)
    const ids = active.map(p => p.id)
    setAxes(a => {
      const x = ids.includes(a[0]) ? a[0] : ids.find(i => i !== a[1]) ?? ids[0] ?? ''
      return [x, ids.includes(a[1]) && a[1] !== x ? a[1] : ids.find(i => i !== x) ?? x]
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])

  const plan = async () => {
    const sig = signature
    setErr(''); setBusy(true)
    try { const r = await api.doe(model, params, doe, seg); if (sig === sigRef.current) { setRows(r); setSel(null) } }
    catch (e) { setErr(`組み合わせを選べませんでした: ${(e as Error).message}`) }
    setBusy(false)
  }
  const start = async (overwrite: boolean) => {
    setAsking(false); setErr(''); setStarting(true); setLost(false)
    try {
      const fm = formatsAvail.filter(k => formats[k] !== false)
      const r = await api.generate({ project: project(), out_name: outName.trim(), formats: fm, method: morphMethod, overwrite,
        samples: rows.length ? rows : undefined })
      setJobPath(r.path); setJobRows([]); setBegan(Date.now())
      let since = 0, miss = 0
      const poll = async () => {
        try {
          const j = await api.job(r.job, since)
          miss = 0
          since += j.rows.length
          setJob(j)
          if (j.rows.length) setJobRows(old => [...old, ...j.rows])
          onMaking(j.status === 'running' ? `作成中 ${j.done}/${j.total}` : '')
          if (j.status !== 'running') {
            const o = await api.outputs().catch(() => outputs)
            setOutputs(o); setOutName(freshName(o.map(x => x.name)))
            return
          }
        } catch {
          // 一時的に切れただけなら続ける。5 回続けてだめなら、止まったことを見せる
          if (++miss >= 5) { setLost(true); setJob(j => j && { ...j, status: 'error', error: null }); onMaking(''); return }
        }
        timer.current = window.setTimeout(poll, 600)
      }
      await poll()
    } catch (e) { setErr(`作り始められませんでした: ${(e as Error).message}`) }
    setStarting(false)
  }

  const jobRef = useReveal<HTMLDivElement>(job?.id)
  const rowsRef = useReveal<HTMLDivElement>(rows.length ? rows : null)
  const running = job?.status === 'running'
  // 「中止する」が消えたあとは、結果へ移る
  useEffect(() => { if (!hidden && job && !running && lostFocus()) focusOn(jobRef.current) }, [running])
  const fixed = doe.method === 'grid' || doe.method === 'oat'
  const total = doe.method === 'grid' ? Math.pow(Math.max(2, doe.levels), active.length) : null
  const suggestN = Math.max(10, active.length * 10)
  const nFormats = formatsAvail.filter(k => formats[k] !== false).length
  const same = outputs.find(o => o.name === outName.trim())
  const count = rows.length || (fixed ? total : doe.n)
  const blocked = !active.length ? '「範囲を決める」で、変える寸法を 1 つ以上選んでください'
    : hasErrors ? '「変えたい所を選ぶ」に、直す必要のある寸法があります'
      : !outName.trim() ? '保存するフォルダの名前を入れてください' : !nFormats ? '保存する形式を 1 つ以上選んでください' : ''
  const failed = jobRows.filter(r => r.status !== 'ok')
  const left = running && job.done > 1 ? Math.ceil((Date.now() - began) / job.done * (job.total - job.done) / 1000) : 0

  return (
    <section hidden={hidden}>
      <div className="sl-stepbody">
        <div className="sl-stack-s">
          <h2>いろいろな組み合わせの形状を作ります</h2>
          <p>範囲の中をまんべんなく試せるように、組み合わせを自動で選びます。</p>
        </div>

        {job && (
          <div ref={jobRef} className="sl-card" role="status">
            <h3>{running ? `● 作っています… ${job.done}/${job.total}` : lost ? '× 進み具合が分からなくなりました' : job.status === 'done' ? (job.ok ? (failed.length ? `! ${job.ok} 形状を作りました（${failed.length} 件は作れませんでした）` : `✓ ${job.ok} 形状を作りました`) : '× 1 つも作れませんでした')
              : job.status === 'cancelled' ? `− 中止しました（${job.ok} 形状は保存済み）` : '× 途中で失敗しました'}</h3>
            {running && <div className="sl-bar"><div style={{ width: `${(100 * job.done) / Math.max(job.total, 1)}%` }} /></div>}
            {running && <div className="sl-card-foot"><span className="sl-sub">{left > 0 ? `あと約 ${left < 90 ? `${left} 秒` : `${Math.ceil(left / 60)} 分`}` : 'まもなく目安の時間が出ます'}</span></div>}
            {lost && <p>サーバーとの接続が切れました。start.bat の画面が開いているか確かめてください。作り終えた分は、下のフォルダに残っています。</p>}
            {job.status === 'error' && job.error && <div className="sl-note err" role="alert">{job.error}</div>}
            {failed.length > 0 && (
              <Fold title={`作れなかった組み合わせ ${failed.length} 件`}>
                <p className="sl-sub">寸法の範囲を狭めるか、寸法どうしの条件を足すと減らせます。</p>
                {failed.map(r => <div key={r.sample} className="sl-field-err">× {r.sample}: {r.error}</div>)}
              </Fold>
            )}
            {!running && <p className="sl-sub">保存先 <code>{jobPath}</code></p>}
          </div>
        )}

        <label className="sl-field"><span className="sl-label">作る数</span>
          {fixed ? <span>{total != null ? `${total} 形状（選び方と段階の数で決まります）` : '選び方と段階の数で決まります'}</span>
            : <NumInput int min={1} max={2000} step={1} value={doe.n} onChange={n => onDoe({ ...doe, n })} />}
          {!fixed && <span className="sl-sub">目安は {suggestN} 以上（寸法の数 × 10）</span>}
        </label>
        {total != null && total > 500 && <div className="sl-note warn">! {total} 形状は、時間がかかります。段階の数を減らすか、別の選び方にしてください。</div>}

        <Fold title="組み合わせの選び方" note={methods[doe.method]}>
          <label className="sl-field"><span className="sl-label">方法</span>
            <select className="sl-input" value={doe.method} onChange={e => onDoe({ ...doe, method: e.target.value })}>
              {Object.entries(methods).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <span className="sl-sub">{METHOD_HINT[doe.method]}</span>
          </label>
          {fixed
            ? <label className="sl-field"><span className="sl-label">1 つの寸法を何段階に分けるか</span><NumInput int min={2} max={11} step={1} value={doe.levels} onChange={levels => onDoe({ ...doe, levels })} /></label>
            : <label className="sl-field"><span className="sl-label">乱数の種</span><NumInput int min={0} step={1} value={doe.seed} onChange={seed => onDoe({ ...doe, seed })} />
              <span className="sl-sub">同じ数なら、同じ組み合わせになります。</span></label>}
        </Fold>

        {rows.length > 0 && (
          <div ref={rowsRef} className="sl-stack-s">
            <h3>選んだ組み合わせ {rows.length} 件</h3>
            <p className="sl-sub">点か番号を押すと、その形を 3D で確かめられます。</p>
            <Scatter rows={rows} params={active} axes={axes} sel={sel} onSel={i => { setSel(i); onPreview(rows[i]) }} />
            <div className="sl-range">
              {['横軸', '縦軸'].map((label, k) => (
                <label key={k} className="sl-field"><span className="sl-label">{label}</span>
                  <select className="sl-input" value={axes[k]} onChange={e => setAxes(a => (k ? [a[0], e.target.value] : [e.target.value, a[1]]) as [string, string])}>
                    {active.map(p => <option key={p.id} value={p.id}>{p.name || p.key}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="sl-table-wrap">
              <table className="sl-table">
                <thead><tr><th>番号</th>{active.map(p => <th key={p.id}>{p.name || p.key}</th>)}</tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className={sel === i ? 'sel' : ''} onClick={() => { setSel(i); onPreview(r) }}>
                      <td><button aria-pressed={sel === i} aria-label={`${i + 1} 番の形を見る`}>{i + 1}</button></td>{active.map(p => <td key={p.id}>{fmt(r[p.id])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="sl-stack-s">
          <label className="sl-field"><span className="sl-label">保存するフォルダの名前</span>
            <input className="sl-input" value={outName} onChange={e => setOutName(e.target.value)} />
            <span className="sl-sub">場所: <code>{dataDir}/outputs</code></span>
          </label>
          {same && <div className="sl-note warn">! 同じ名前のフォルダ（{same.samples} 形状）があります。作ると、今の中身は消えます。</div>}
          <fieldset className="sl-group">
            <legend className="sl-label">保存する形式</legend>
            <div className="sl-stack-s">
              {formatsAvail.map(k => (
                <label key={k} className="sl-check">
                  <input type="checkbox" checked={formats[k] !== false} onChange={e => setFormats({ ...formats, [k]: e.target.checked })} />
                  <span>{k.toUpperCase()} <span className="sl-sub">{FORMAT_HINT[k]}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        {outputs.length > 0 && (
          <Fold title="これまでに作った形状" note={`${outputs.length} 件`}>
            <ul className="sl-list">
              {[...outputs].reverse().map(o => (
                <li key={o.name} className="sl-row" style={{ padding: '4px 12px', flexWrap: 'nowrap' }}>
                  <span title={o.path} style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{o.name}<br /><span className="sl-sub">{o.samples} 形状</span></span>
                  <a className="sl-btn sl-small" href={api.zipUrl(o.name)}>ZIP で保存</a>
                </li>
              ))}
            </ul>
          </Fold>
        )}
      </div>

      <div className="sl-foot">
        {err && <div className="sl-note err" role="alert">× {err}</div>}
        {blocked && !running && <span className="sl-field-err">{blocked}</span>}
        <div className="sl-row">
          {running && <button className="sl-btn" onClick={() => api.cancel(job.id).catch(e => setErr(`中止できませんでした: ${(e as Error).message}`))}>中止する</button>}
          {!rows.length && !running && <button className="sl-btn" disabled={!active.length || hasErrors} aria-disabled={busy} onClick={() => { if (!busy) plan() }}>{busy ? '選んでいます…' : '組み合わせを見る'}</button>}
          <button className="sl-btn sl-primary" disabled={!!blocked && !running} aria-disabled={running || starting}
            onClick={() => { if (running || starting) return; if (same) setAsking(true); else start(false) }}>
            {running || starting ? '作っています…' : count ? `${count} 形状を作る` : '形状を作る'}</button>
        </div>
      </div>
      {asking && same && (
        <Dialog danger title="前に作った形状を消して、作り直しますか？" action={`${same.samples} 形状を消して作る`} onOk={() => start(true)} onClose={() => setAsking(false)}>
          <p>フォルダ「{same.name}」の中身（{same.samples} 形状）が消えます。元には戻せません。残したいときは、別の名前にしてください。</p>
        </Dialog>
      )}
    </section>
  )
}

function Scatter({ rows, params, axes, sel, onSel }: {
  rows: Record<string, number>[]; params: Param[]; axes: [string, string]; sel: number | null; onSel: (i: number) => void
}) {
  const px = params.find(p => p.id === axes[0]), py = params.find(p => p.id === axes[1])
  if (!px || !py) return null
  const W = 340, H = 220, L = 52, B = 40, T = 8, R = 8
  const sx = (v: number) => L + ((v - px.min) / ((px.max - px.min) || 1)) * (W - L - R)
  const sy = (v: number) => H - B - ((v - py.min) / ((py.max - py.min) || 1)) * (H - B - T)
  return (
    <svg className="sl-scatter" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${px.name || px.key} と ${py.name || py.key} の組み合わせ`}>
      <rect x={L} y={T} width={W - L - R} height={H - B - T} className="sl-sc-bg" />
      <text x={(W + L) / 2} y={H - 6} textAnchor="middle">{px.name || px.key}</text>
      <text x={12} y={(H - B) / 2} textAnchor="middle" transform={`rotate(-90 12 ${(H - B) / 2})`}>{py.name || py.key}</text>
      <text x={L} y={H - B + 16} textAnchor="start">{fmt(px.min)}</text>
      <text x={W - R} y={H - B + 16} textAnchor="end">{fmt(px.max)}</text>
      <text x={L - 4} y={H - B} textAnchor="end">{fmt(py.min)}</text>
      <text x={L - 4} y={T + 12} textAnchor="end">{fmt(py.max)}</text>
      {rows.map((r, i) => (
        <circle key={i} cx={sx(r[px.id])} cy={sy(r[py.id])} r={sel === i ? 6 : 4} className={`sl-sc-dot ${sel === i ? 'on' : ''}`} onClick={() => onSel(i)}><title>{i + 1} 番</title></circle>
      ))}
    </svg>
  )
}
