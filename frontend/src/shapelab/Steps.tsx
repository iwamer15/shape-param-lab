// 手順バー（1〜4）と、1 読み込む・3 範囲を決める の画面
import { useEffect, useRef, useState } from 'react'
import type { ShapeApi } from './api'
import type { CheckResult, DoeSettings, ModelInfo, Param, RangeResult } from './types'
import { Elapsed, Fold, NumInput, useReveal } from './ui'
import { PALETTE, fmt } from './util'

export type Step = 1 | 2 | 3 | 4
export const STEPS: { n: Step; title: string; hint: string }[] = [
  { n: 1, title: '形状を読み込む', hint: 'STEP・STL・INP' },
  { n: 2, title: '変えたい所を選ぶ', hint: '面をクリック' },
  { n: 3, title: '範囲を決める', hint: '最小〜最大' },
  { n: 4, title: '形状を作る', hint: 'まとめて作成' },
]

export function StepBar({ step, enabled, done, making, onStep }: {
  step: Step; enabled: (n: Step) => boolean; done: (n: Step) => boolean; making: string; onStep: (n: Step) => void
}) {
  return (
    <nav className="sl-steps" aria-label="手順">
      {STEPS.map(s => {
        const ok = enabled(s.n)
        return (
          <button key={s.n} className={`sl-step ${step === s.n ? 'on' : ''} ${done(s.n) ? 'done' : ''}`} aria-current={step === s.n ? 'step' : undefined}
            disabled={!ok} title={ok ? s.title : s.n === 2 ? '先に、形状を読み込んでください' : '先に、変えたい所を 1 つ以上選んでください'} onClick={() => onStep(s.n)}>
            <span className="sl-step-n">{done(s.n) && step !== s.n ? '✓' : s.n}</span>
            <span className="sl-step-t">{s.title}<small>{s.n === 4 && making ? `● ${making}` : s.hint}</small></span>
          </button>
        )
      })}
    </nav>
  )
}

// ---- 1 読み込む ---------------------------------------------------------------

const ACCEPT = '.step,.stp,.iges,.igs,.brep,.brp,.stl,.inp'

interface LoadProps {
  models: { name: string }[]
  projects: { name: string }[]
  model: string
  info: ModelInfo | null
  busy: boolean
  onUpload: (f: File) => void
  onOpen: (name: string) => void
  onProject: (name: string) => void
  onDemo: (kind: 'step' | 'stl' | 'fillet') => void
  seg: number
  onResegment: (angle: number) => void
  onNext: () => void
}

export function LoadStep(p: LoadProps) {
  const file = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [segDraft, setSegDraft] = useState(p.seg)
  useEffect(() => setSegDraft(p.seg), [p.seg])
  const m = p.info?.model
  return (
    <section>
      <div className="sl-stepbody">
        <h2>形状を読み込みます</h2>
        <button className={`sl-drop ${over ? 'over' : ''}`} disabled={p.busy} onClick={() => file.current?.click()}
          onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={() => setOver(false)}>
          <b>ファイルを選ぶ</b>
          <span>または、この画面のどこかにドロップ</span>
          <span className="sl-sub">CAD: STEP・IGES・BREP ／ メッシュ: STL・INP（Abaqus・CalculiX）</span>
        </button>
        <input ref={file} type="file" hidden accept={ACCEPT}
          onChange={e => { const f = e.target.files?.[0]; if (f) p.onUpload(f); e.target.value = '' }} />

        {p.info && m && (
          <div className="sl-card">
            <h3>✓ {p.model} を読み込みました</h3>
            <p className="sl-sub">{m.label}。
              {m.type === 'mesh'
                ? <>面を自動で見分けました: 平らな面 {m.planes}・円筒（穴やボス）{m.cylinders}・円錐（抜き勾配）{m.cones ?? 0}
                  ・角の丸み {p.info.faces.filter(f => f.fillet_r != null).length}・その他 {(m.others ?? 0) + (m.spheres ?? 0)}</>
                : <>面は {m.faces} 枚です</>}
            </p>
            {m.warnings.length > 0 && <div className="sl-note warn">! {m.warnings.join(' / ')}</div>}
            {m.type === 'mesh' && (
              <Fold title="面の見分け方を調整する" note="うまく分かれないとき">
                <label className="sl-field"><span className="sl-label">面の向きのずれを許す角度: {segDraft}°</span>
                  <input type="range" min={5} max={89} step={1} value={segDraft} onChange={e => setSegDraft(parseInt(e.target.value))} />
                  <span className="sl-sub">穴やボスが細かく分かれてしまうときは、大きくしてください。
                    頂点が面から {fmt(m.seg_tol, 3)} mm 以内なら同じ面とみなしています。</span>
                </label>
                <div className="sl-row"><button className="sl-btn" disabled={segDraft === p.seg || p.busy} onClick={() => p.onResegment(segDraft)}>{segDraft}° で見分け直す</button></div>
              </Fold>
            )}
          </div>
        )}

        {p.projects.length > 0 && (
          <label className="sl-field"><span className="sl-label">保存した設定から続ける</span>
            <select className="sl-input" value="" disabled={p.busy} onChange={e => e.target.value && p.onProject(e.target.value)}>
              <option value="">設定を選ぶ…</option>
              {p.projects.map(x => <option key={x.name} value={x.name}>{x.name}</option>)}
            </select>
          </label>
        )}
        {p.models.length > 0 && (
          <div className="sl-stack-s">
            <h3>読み込んだことのある形状</h3>
            <ul className="sl-list">
              {p.models.map(x => (
                <li key={x.name}><button className={`sl-list-item ${x.name === p.model ? 'on' : ''}`} disabled={p.busy} onClick={() => p.onOpen(x.name)}>
                  <span>{x.name}</span><span className="sl-sub">{x.name === p.model ? '✓ 表示中' : /\.(stl|inp)$/i.test(x.name) ? 'メッシュ' : 'CAD'}</span>
                </button></li>
              ))}
            </ul>
          </div>
        )}
        <Fold title="デモの形状で試す" open={!p.models.length}>
          <div className="sl-row">
            <button className="sl-btn" disabled={p.busy} onClick={() => p.onDemo('step')}>CAD</button>
            <button className="sl-btn" disabled={p.busy} onClick={() => p.onDemo('stl')}>STL</button>
            <button className="sl-btn" disabled={p.busy} onClick={() => p.onDemo('fillet')}>角の丸み付きの STL</button>
          </div>
        </Fold>
      </div>
      {p.model && <div className="sl-foot"><div className="sl-row"><button className="sl-btn sl-primary" onClick={p.onNext}>次へ: 変えたい所を選ぶ</button></div></div>}
    </section>
  )
}

// ---- 3 範囲を決める -------------------------------------------------------------

interface RangeProps {
  api: ShapeApi
  model: string
  seg: number
  morphMethod: string
  params: Param[]
  checks: Record<string, CheckResult>
  doe: DoeSettings
  onDoe: (d: DoeSettings) => void
  onChange: (p: Param) => void
  onNext: () => void
}

const r05 = (v: number) => Math.round(v * 2) / 2

export function RangeStep(p: RangeProps) {
  const [res, setRes] = useState<RangeResult[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const active = p.params.filter(x => x.enabled !== false)
  const bad = active.filter(x => !(x.min < x.max))
  const ncons = (p.doe.constraints ?? []).filter(c => c.trim()).length
  // 範囲や条件を変えたら、前の確認結果は古いので消す
  const run = useRef(0)
  useEffect(() => { run.current++; setRes(null); setErr(''); setBusy(false) }, [p.params, p.doe])
  const check = async () => {
    const id = ++run.current
    setBusy(true); setErr(''); setRes(null)
    try { const r = await p.api.rangeCheck(p.model, p.params, p.morphMethod, p.seg, p.doe.constraints ?? []); if (id === run.current) setRes(r) }
    catch (e) { if (id === run.current) setErr(String((e as Error).message)) }
    if (id === run.current) setBusy(false)
  }
  const result = useReveal<HTMLDivElement>(res ?? err)
  const ngCount = res?.filter(r => !r.ok).length ?? 0
  const blocked = !active.length ? '変える寸法を 1 つ以上選んでください' : bad.length ? `「${bad[0].name || bad[0].key}」の最小と最大を見直してください` : ''
  return (
    <section>
      <div className="sl-stepbody">
        <div className="sl-stack-s">
          <h2>どこからどこまで変えるか決めます</h2>
          <p>この範囲の中で、いろいろな組み合わせの形を作ります。</p>
        </div>
        {p.params.map((x, i) => {
          const base = p.checks[x.id]?.base
          const name = x.name || x.key
          if (base == null) return null
          const off = x.enabled === false
          const pos = Math.min(100, Math.max(0, ((base - x.min) / ((x.max - x.min) || 1)) * 100))
          const set = (w: number) => p.onChange({ ...x, min: r05(base - w), max: r05(base + w) })
          return (
            <div key={x.id} className={`sl-card ${off ? 'sl-param-off' : ''}`}>
              <div className="sl-card-head">
                <span className="sl-swatch" style={{ background: PALETTE[i % PALETTE.length] }} />
                <h3 style={{ flex: 1 }}>{name}</h3>
                <label className="sl-check"><input type="checkbox" aria-label={`${name} を変える`} checked={!off} onChange={e => p.onChange({ ...x, enabled: e.target.checked })} />変える</label>
              </div>
              {off ? <p className="sl-sub">元の値 {x.kind === 'diameter' ? 'φ' : ''}{fmt(base)} mm のままにします</p> : <>
                <div className="sl-range">
                  <label className="sl-field"><span className="sl-label">最小（mm）</span><NumInput label={`${name} の最小（mm）`} value={x.min} step={x.step || 0.5} onChange={v => p.onChange({ ...x, min: v })} /></label>
                  <label className="sl-field"><span className="sl-label">最大（mm）</span><NumInput label={`${name} の最大（mm）`} value={x.max} step={x.step || 0.5} onChange={v => p.onChange({ ...x, max: v })} /></label>
                </div>
                <div className="sl-rangebar" aria-hidden><div className="sl-rangebar-track" /><div className="sl-rangebar-base" style={{ left: `${pos}%` }} /></div>
                <div className="sl-row">
                  <span className="sl-sub" style={{ flex: 1 }}>元の値 {x.kind === 'diameter' ? 'φ' : ''}{fmt(base)} mm</span>
                  {Math.abs(base) > 1e-9 && [0.1, 0.2, 0.3].map(r => (
                    <button key={r} className="sl-btn sl-small" title={`元の値から ±${r * 100}% にする`} onClick={() => set(Math.max(Math.abs(base) * r, 0.5))}>±{r * 100}%</button>
                  ))}
                </div>
                {!(x.min < x.max) ? <div className="sl-field-err">× 最小は、最大より小さくしてください</div>
                  : (base < x.min || base > x.max) && <div className="sl-note warn">! 元の値が範囲の外です。このままでも作れます。</div>}
              </>}
            </div>
          )
        })}

        <Fold title="寸法どうしの条件" note={ncons ? `${ncons} 件` : 'なくてもよい'} open={ncons > 0}>
          <p className="sl-sub">例: リブの上面を、ボスより低く保つ。1 行に 1 つ、下の列名を使って書きます。</p>
          <textarea className="sl-input sl-cons" aria-label="寸法どうしの条件" rows={Math.max(2, (p.doe.constraints?.length ?? 0) + 1)} spellCheck={false}
            placeholder="例: rib_h <= bossB_h - 3"
            value={(p.doe.constraints ?? []).join('\n')}
            onChange={e => p.onDoe({ ...p.doe, constraints: e.target.value.split('\n') })} />
          <dl className="sl-keys sl-sub">{active.map(x => <div key={x.id} style={{ display: 'contents' }}><dt><code>{x.key}</code></dt><dd>{x.name}</dd></div>)}</dl>
        </Fold>

        {err && <div ref={result} className="sl-note err" role="alert">× 確かめられませんでした: {err}</div>}
        {res && (
          <div ref={result} className="sl-stack-s" role="status">
            <div className={`sl-note ${ngCount ? 'err' : 'ok'}`}>
              {ngCount ? `× ${ngCount} 件、形が作れませんでした。その寸法の範囲を狭めてください。` : '✓ 端の値でも、すべて形が作れました'}
            </div>
            <ul className="sl-range-list">
              {[...res].sort((a, b) => Number(a.ok) - Number(b.ok)).map((r, i) => (
                <li key={i}>
                  <span className={r.skipped ? 'sl-sub' : r.ok ? 'ok' : 'ng'}>{r.skipped ? '−' : r.ok ? '✓' : '×'}</span> {r.label}
                  {r.skipped && <span className="sl-sub">（条件に合わないので、確かめていません）</span>}
                  {!r.ok && !r.skipped && <div className="sl-field-err">{r.error}</div>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="sl-foot">
        {blocked && <span className="sl-field-err">{blocked}</span>}
        <div className="sl-row">
          <button className="sl-btn" disabled={!!blocked} aria-disabled={busy} onClick={() => { if (!busy) check() }}
            title="各寸法を最小・最大にしても形が作れるかを、先に確かめます">{busy ? <>確かめています… <Elapsed /></> : '端の値で試す'}</button>
          <button className="sl-btn sl-primary" disabled={!!blocked} onClick={p.onNext}>次へ: 形状を作る</button>
        </div>
      </div>
    </section>
  )
}
