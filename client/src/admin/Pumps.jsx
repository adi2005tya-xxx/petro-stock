import { useEffect, useState } from 'react';
import { adminGet, adminAct } from './adminApi.js';
import { Editable } from './Parts.jsx';
import { Grid, Row } from './xl.jsx';

// Sheet 1: every petrol pump, one row each. Edit name / city / phone / status right in the cells.
export default function Pumps({ refreshKey, onOpen, onAdd, onChanged }) {
  const [pumps, setPumps] = useState(null);
  useEffect(() => { adminGet().then((d) => setPumps(d.pumps)).catch(() => setPumps([])); }, [refreshKey]);
  const save = async (id, patch) => { if (await adminAct({ action: 'update_pump', id, ...patch })) onChanged(); };
  return (
    <Grid title="Petrol pumps" heads={['Code', 'Pump name', 'City', 'Owner', 'Phone', 'Machines', 'Meters', 'People', 'Status', 'Link', '']}
      tools={<button className="xb primary" onClick={onAdd}>＋ New pump</button>}>
      {pumps && pumps.map((p) => (
        <Row key={p.id} onDoubleClick={() => onOpen(p.id)}>
          <td className="ro mono">{p.code}</td>
          <td><Editable value={p.name} onSave={(v) => v && save(p.id, { name: v })} /></td>
          <td><Editable value={p.city} onSave={(v) => save(p.id, { city: v })} /></td>
          <td className="ro">{p.owner_name || ''}</td>
          <td><Editable value={p.phone} inputMode="tel" onSave={(v) => save(p.id, { phone: v })} /></td>
          <td className="num ro">{p.machines}</td><td className="num ro">{p.meters}</td><td className="num ro">{p.people}</td>
          <td><select value={p.active ? 'yes' : 'no'} onChange={(e) => save(p.id, { active: e.target.value === 'yes' })}><option value="yes">Active</option><option value="no">Disabled</option></select></td>
          <td className="ro mono">/{p.code}</td>
          <td className="act"><button className="xb" onClick={() => onOpen(p.id)}>Open ▸</button></td>
        </Row>))}
      {pumps && !pumps.length && <Row cls="hint"><td colSpan={11} className="ro">No petrol pumps yet — click “＋ New pump”.</td></Row>}
      <Row cls="newrow" onDoubleClick={onAdd}><td colSpan={11} className="ro"><button className="xb link" onClick={onAdd}>＋ Add a petrol pump…</button></td></Row>
    </Grid>
  );
}
