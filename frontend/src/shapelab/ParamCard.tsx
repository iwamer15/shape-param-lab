// 寸法 1 件分のカード。ふだんは「名前・スライダー・値」だけ。種類・面・係数・列名は「詳細設定」に入れる
import type { CheckResult, FaceInfo, Kind, Param } from './types'
import { Fold, NumInput } from './ui'
import { fmt, parallelPlanes } from './util'

interface Props {
  p: Param
  color: string
  check?: CheckResult
  value: number | undefined
  faces: FaceInfo[]
  kinds: Record<string, string>
  active: boolean
  pickMode: 'faces' | 'ref' | null
  onSelect: () => void
  onChange: (p: Param) => void
  onValue: (v: number | undefined) => void
  onPick: (mode: 'faces' | 'ref' | null) => void
  onDelete: () => void
}

export function ParamCard({ p, color, check, value, faces, kinds, active, pickMode, onSelect, onChange, onValue, onPick, onDelete }: Props) {
  const base = check?.base ?? null
  const cur = value ?? base ?? 0
  const step = p.step && p.step > 0 ? p.step : 0.1
  const set = (patch: Partial<Param>) => onChange({ ...p, ...patch })
  const refCands = p.kind === 'distance' && p.faces[0] ? parallelPlanes(faces, p.faces[0].face) : []
  const err = check?.error
  const delta = base != null ? cur - base : 0
  const unit = p.kind === 'diameter' ? 'φ' : ''
  const name = p.name || p.key

  return (
    <div className={`sl-card sl-param ${active ? 'on' : ''} ${p.enabled === false ? 'sl-param-off' : ''}`} onClick={onSelect} onFocus={onSelect}>
      <div className="sl-card-head">
        <span className="sl-swatch" style={{ background: color }} />
        <input className="sl-input sl-name" aria-label="寸法の名前" value={p.name} placeholder="名前（例: 板厚）" onChange={e => set({ name: e.target.value })} />
        <button className="sl-btn sl-quiet sl-icon" aria-label={`${name} を外す`} title="この寸法を外す" onClick={e => { e.stopPropagation(); onDelete() }}>×</button>
      </div>

      <div className="sl-slider">
        <input type="range" aria-label={`${name} の値`} min={p.min} max={p.max} step={step} value={Math.min(Math.max(cur, p.min), p.max)}
          disabled={!!err} onChange={e => onValue(parseFloat(e.target.value))} />
        <span className="sl-with-unit">
          {unit}<NumInput label={`${name} の値（mm）`} value={cur} step={step} disabled={!!err || base == null} onChange={onValue} />mm
        </span>
      </div>
      <div className="sl-sub sl-card-foot">
        <span>
          元の値 {base == null ? '—' : `${unit}${fmt(base)}`} mm
          {base != null && Math.abs(delta) > 1e-9 && <span className="sl-delta">（{delta > 0 ? '+' : ''}{fmt(delta)}）</span>}
        </span>
        {value !== undefined && base != null && Math.abs(delta) > 1e-9 &&
          <button className="sl-btn sl-quiet sl-small" onClick={e => { e.stopPropagation(); onValue(undefined) }}>元の値に戻す</button>}
      </div>
      {err && <div className="sl-note err" role="alert">× {err}<br />「詳細設定」で面を選び直すか、この寸法を外してください。</div>}

      <Fold title="詳細設定" note={p.enabled === false ? '形状を作るときは元の値のまま' : undefined}>
        <label className="sl-field"><span className="sl-label">種類</span>
          <select className="sl-input" value={p.kind} onChange={e => set({ kind: e.target.value as Kind, ref_face: e.target.value === 'distance' ? p.ref_face : null })}>
            {Object.entries(kinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <fieldset className="sl-group">
          <legend className="sl-label">動かす面と倍率</legend>
          <div className="sl-chips">
            {p.faces.map((f, i) => {
              const label = faces[f.face]?.label ?? `#${f.face}`
              return (
                <div className="sl-chip" key={f.face}>
                  <span>{label}</span><span aria-hidden>×</span>
                  <NumInput label={`${label} の倍率`} step={0.1} value={f.coef} onChange={v => set({ faces: p.faces.map((g, j) => j === i ? { ...g, coef: v } : g) })} />
                  <button className="sl-btn sl-quiet sl-icon" aria-label={`${label} を外す`} title="この面を外す" onClick={() => set({ faces: p.faces.filter((_, j) => j !== i) })}>×</button>
                </div>
              )
            })}
            <span className="sl-sub">倍率は、寸法が 1 mm 変わるときに面が動く量です。両側へ均等に広げるときは 0.5 ずつにします。</span>
            <button className="sl-btn sl-small" aria-pressed={pickMode === 'faces'} onClick={() => onPick(pickMode === 'faces' ? null : 'faces')}>
              {pickMode === 'faces' ? '面を選び終える' : '動かす面を足す・外す'}
            </button>
          </div>
        </fieldset>
        {p.kind === 'distance' && (
          <div className="sl-stack-s">
            <label className="sl-field"><span className="sl-label">測る基準の面</span>
              <select className="sl-input" value={p.ref_face ?? ''} onChange={e => set({ ref_face: e.target.value === '' ? null : parseInt(e.target.value) })}>
                <option value="">（選んでください）</option>
                {refCands.map(c => <option key={c.face.id} value={c.face.id}>{c.face.label}　距離 {fmt(c.dist)} mm</option>)}
                {p.ref_face != null && !refCands.some(c => c.face.id === p.ref_face) &&
                  <option value={p.ref_face}>{faces[p.ref_face]?.label ?? `#${p.ref_face}`}</option>}
              </select>
            </label>
            <button className="sl-btn sl-small" aria-pressed={pickMode === 'ref'} onClick={() => onPick(pickMode === 'ref' ? null : 'ref')}>
              {pickMode === 'ref' ? '選ぶのをやめる' : '3D で基準の面を選ぶ'}
            </button>
          </div>
        )}
        <label className="sl-field"><span className="sl-label">書き出すときの列名</span>
          <input className="sl-input" value={p.key} onChange={e => set({ key: e.target.value })} />
          <span className="sl-sub">conditions.csv に入る名前です。英数字と _ を使います。</span>
        </label>
        <label className="sl-check"><input type="checkbox" checked={p.enabled !== false} onChange={e => set({ enabled: e.target.checked })} />形状を作るときに、この寸法を変える</label>
      </Fold>
    </div>
  )
}
