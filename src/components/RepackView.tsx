import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Scale, Trash2 } from 'lucide-react';
import { BagLog, BagWeightEntry, LegoSet } from '../types';

interface RepackViewProps {
  bagLogs: BagLog[];
  sets: LegoSet[];
  onCreateBagLog: (log: {
    setNumber: string;
    setName: string;
    bucketWeightOz: number | null;
    targetWeightOz: number | null;
  }) => Promise<boolean>;
  onAddBagEntry: (entry: {
    setNumber: string;
    bag: string;
    sortOrder: number;
    originalOz: number | null;
    bagOz: number | null;
    repackagedOz: number | null;
    startPage: string;
    note: string;
  }) => Promise<boolean>;
  onDeleteBagEntry: (entry: BagWeightEntry) => Promise<boolean>;
  onToast: (msg: string) => void;
}

export const RepackView: React.FC<RepackViewProps> = ({
  bagLogs,
  sets,
  onCreateBagLog,
  onAddBagEntry,
  onDeleteBagEntry,
  onToast,
}) => {
  const [selectedSetNum, setSelectedSetNum] = useState<string>(
    bagLogs[0]?.setNumber || ''
  );
  const [newBagNum, setNewBagNum] = useState('');
  const [newWeightOz, setNewWeightOz] = useState('');
  const [subtractBucket, setSubtractBucket] = useState(false);
  const [newStartPage, setNewStartPage] = useState('');
  const [newNote, setNewNote] = useState('');
  const [creatingForSet, setCreatingForSet] = useState('');
  const [saving, setSaving] = useState(false);

  const activeLog = useMemo(() => {
    return bagLogs.find((b) => b.setNumber === selectedSetNum) || bagLogs[0] || null;
  }, [bagLogs, selectedSetNum]);

  const totalOz = useMemo(() => {
    if (!activeLog) return 0;
    return activeLog.entries.reduce((acc, e) => acc + (e.repackagedOz || e.originalOz || 0), 0);
  }, [activeLog]);

  const missingAlerts = useMemo(() => {
    if (!activeLog) return [];
    return activeLog.entries.filter((e) => e.note && e.note.trim().length > 0);
  }, [activeLog]);

  const setsWithoutLog = useMemo(() => {
    const existing = new Set(bagLogs.map((b) => b.setNumber));
    return sets.filter((s) => !existing.has(s.setNumber)).sort((a, b) => a.name.localeCompare(b.name));
  }, [bagLogs, sets]);

  const handleAddBag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLog || !newBagNum.trim()) return;
    setSaving(true);
    let oz = newWeightOz ? Number(newWeightOz) : null;
    if (oz !== null && subtractBucket && activeLog.bucketWeightOz) {
      oz = Math.max(0, Math.round((oz - activeLog.bucketWeightOz) * 100) / 100);
    }
    const maxOrder = activeLog.entries.reduce((m, item) => Math.max(m, item.sortOrder ?? 0), -1);
    const ok = await onAddBagEntry({
      setNumber: activeLog.setNumber,
      bag: newBagNum.trim(),
      sortOrder: maxOrder + 1,
      originalOz: null,
      bagOz: null,
      repackagedOz: oz,
      startPage: newStartPage.trim(),
      note: newNote.trim(),
    });
    setSaving(false);
    if (ok) {
      onToast(`Added Bag ${newBagNum.trim()} to ${activeLog.setName}`);
      setNewBagNum('');
      setNewWeightOz('');
      setNewStartPage('');
      setNewNote('');
    }
  };

  const handleDeleteEntry = async (entry: BagWeightEntry) => {
    const ok = await onDeleteBagEntry(entry);
    if (ok) onToast(`Removed Bag ${entry.bag}`);
  };

  const handleCreateNewLog = async () => {
    const target = sets.find((s) => s.setNumber === creatingForSet);
    if (!target) return;
    setSaving(true);
    const ok = await onCreateBagLog({
      setNumber: target.setNumber,
      setName: target.name,
      bucketWeightOz: 2.34,
      targetWeightOz: 6.0,
    });
    setSaving(false);
    if (ok) {
      setSelectedSetNum(target.setNumber);
      setCreatingForSet('');
      onToast(`Created repack log for ${target.name}`);
    }
  };

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.025em' }}>
          Repackaging Bag Weights
        </h1>
        <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          Weigh disassembled sections to catch missing bricks and track instruction page splits
        </div>
      </div>

      {/* Selector pills */}
      <div className="pill-strip" style={{ marginBottom: 14 }}>
        {bagLogs.map((b) => (
          <button
            key={b.id}
            type="button"
            className={`filter-pill ${activeLog?.setNumber === b.setNumber ? 'active' : ''}`}
            onClick={() => setSelectedSetNum(b.setNumber)}
          >
            {b.setName} ({b.entries.length})
          </button>
        ))}
      </div>

      {activeLog && (
        <div className="bag-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <div>
              <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-tertiary)', fontWeight: 700 }}>
                {activeLog.setNumber}
              </div>
              <h2 style={{ margin: '2px 0 0', fontSize: 18, fontWeight: 800 }}>{activeLog.setName}</h2>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {totalOz.toFixed(1)} oz
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>
                {(totalOz / 16).toFixed(2)} lbs · {activeLog.entries.length} bags
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
              marginTop: 10,
              fontSize: 12,
              color: 'var(--ink-secondary)',
            }}
          >
            {activeLog.bucketWeightOz !== null && (
              <span className="mini-badge mono">
                Container tare: {activeLog.bucketWeightOz} oz
              </span>
            )}
            {activeLog.targetWeightOz !== null && (
              <span className="mini-badge mono">
                Target bag: ~{activeLog.targetWeightOz} oz
              </span>
            )}
          </div>

          {missingAlerts.length > 0 && (
            <div
              style={{
                marginTop: 12,
                padding: '10px 12px',
                borderRadius: 12,
                background: 'var(--loss-soft)',
                border: '1px solid rgba(194, 65, 12, 0.2)',
                fontSize: 12.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--loss)', marginBottom: 4 }}>
                <AlertTriangle size={14} />
                Flagged Bag Notes ({missingAlerts.length})
              </div>
              {missingAlerts.map((a) => (
                <div key={a.id} style={{ color: 'var(--ink)' }}>
                  <strong className="mono">Bag {a.bag}:</strong> {a.note}
                </div>
              ))}
            </div>
          )}

          {/* Add new bag row form */}
          <form
            onSubmit={handleAddBag}
            style={{
              marginTop: 14,
              padding: 12,
              background: 'var(--surface-subtle)',
              borderRadius: 14,
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Scale size={14} /> Log Bag / Section Weight
            </div>
            <div className="form-row-2" style={{ marginBottom: 8 }}>
              <input
                type="text"
                placeholder="Bag # (e.g. 22)"
                value={newBagNum}
                onChange={(e) => setNewBagNum(e.target.value)}
                required
                maxLength={32}
                style={{ padding: '9px 10px', borderRadius: 10, border: '1px solid var(--border-strong)', background: 'var(--surface)' }}
              />
              <input
                type="number"
                step="0.01"
                min={0}
                max={500}
                placeholder="Weight (oz)"
                value={newWeightOz}
                onChange={(e) => setNewWeightOz(e.target.value)}
                style={{ padding: '9px 10px', borderRadius: 10, border: '1px solid var(--border-strong)', background: 'var(--surface)' }}
              />
            </div>
            <div className="form-row-2" style={{ marginBottom: 8 }}>
              <input
                type="text"
                placeholder="Start page (optional)"
                maxLength={64}
                value={newStartPage}
                onChange={(e) => setNewStartPage(e.target.value)}
                style={{ padding: '9px 10px', borderRadius: 10, border: '1px solid var(--border-strong)', background: 'var(--surface)' }}
              />
              <input
                type="text"
                placeholder="Missing piece / note"
                maxLength={300}
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                style={{ padding: '9px 10px', borderRadius: 10, border: '1px solid var(--border-strong)', background: 'var(--surface)' }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              {activeLog.bucketWeightOz !== null ? (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--ink-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={subtractBucket}
                    onChange={(e) => setSubtractBucket(e.target.checked)}
                  />
                  Subtract {activeLog.bucketWeightOz} oz container tare
                </label>
              ) : (
                <span />
              )}
              <button type="submit" className="add-btn-sm" disabled={saving}>
                <Plus size={14} /> Add Bag
              </button>
            </div>
          </form>

          {/* Bag entries table */}
          <div style={{ overflowX: 'auto' }}>
            <table className="bag-table">
              <thead>
                <tr>
                  <th>Bag</th>
                  {activeLog.entries.some((e) => e.originalOz !== null) && <th>Orig oz</th>}
                  <th>Repack oz</th>
                  {activeLog.entries.some((e) => e.startPage) && <th>Start Page</th>}
                  <th>Notes</th>
                  <th style={{ width: 32 }} />
                </tr>
              </thead>
              <tbody>
                {activeLog.entries.map((entry) => {
                  const diff =
                    entry.originalOz !== null && entry.repackagedOz !== null
                      ? entry.repackagedOz - entry.originalOz
                      : null;
                  return (
                    <tr key={entry.id}>
                      <td className="mono" style={{ fontWeight: 700 }}>
                        #{entry.bag}
                      </td>
                      {activeLog.entries.some((e) => e.originalOz !== null) && (
                        <td className="mono">
                          {entry.originalOz !== null ? entry.originalOz.toFixed(2) : '—'}
                        </td>
                      )}
                      <td className="mono">
                        <strong>
                          {entry.repackagedOz !== null ? `${entry.repackagedOz.toFixed(2)}` : '—'}
                        </strong>
                        {diff !== null && (
                          <span
                            style={{
                              marginLeft: 6,
                              fontSize: 10.5,
                              color: Math.abs(diff) > 0.5 ? 'var(--loss)' : 'var(--gain)',
                            }}
                          >
                            ({diff >= 0 ? '+' : ''}
                            {diff.toFixed(2)})
                          </span>
                        )}
                      </td>
                      {activeLog.entries.some((e) => e.startPage) && (
                        <td style={{ color: 'var(--ink-secondary)', fontSize: 12 }}>
                          {entry.startPage || '—'}
                        </td>
                      )}
                      <td>
                        {entry.note ? <span className="bag-note-flag">{entry.note}</span> : '—'}
                      </td>
                      <td>
                        <button
                          type="button"
                          aria-label={`Remove bag ${entry.bag}`}
                          onClick={() => handleDeleteEntry(entry)}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--ink-tertiary)',
                            cursor: 'pointer',
                            padding: 4,
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Start a new repack log for another set */}
      <div className="bag-card">
        <h3 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 800 }}>
          Start Repackaging Log for Another Set
        </h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <select
            className="sort-select"
            style={{ flex: 1 }}
            value={creatingForSet}
            onChange={(e) => setCreatingForSet(e.target.value)}
          >
            <option value="">Choose a set from your vault...</option>
            {setsWithoutLog.map((s) => (
              <option key={s.id} value={s.setNumber}>
                {s.setNumber} — {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-primary"
            disabled={!creatingForSet || saving}
            onClick={handleCreateNewLog}
          >
            Start
          </button>
        </div>
      </div>
    </div>
  );
};
