// The developer clutter page's editor of subjects, settings, their weights and the exceptions.

import { useState } from 'react';
import type { Scoring } from '../search/clutter';
import type { Axis, AxisSettings, PairException, Verdict } from '../search/clutterAxes';
import { addAxisCategory, addDescription, draftHeading, moveDescription, removeCategory, removeDescription, renameCategory, rewordDescription, setAxis, setTag, draftTags, draftSections, verdictChoices, setVerdict, setNeedsFace, weightReworded, type Draft, type DraftWeights } from '../search/clutterEdits';
import { AddField, CommitField, Collapsible, Info, OptionalNumber } from './clutterUi';
import { withWeightOrNone, withLead } from './axesModel';

/** The editor of subjects, settings, their weights and the exceptions; nothing counts until saved and applied. */
export interface AxisEditing {
  draft: Draft;
  weights: DraftWeights;
  exceptions: PairException[];
}

const AXIS_HEADINGS = {
  subject: 'Subjects: what a photo is of',
  setting: 'Settings: where it is',
};

export function AxisEditor({ editing, edited, onChange, settings, scoring, problems, working, canSave, onSave, onDiscard }: {
  editing: AxisEditing;
  /** Whether there are edits not yet applied, to save or discard. */
  edited: boolean;
  onChange: (e: AxisEditing) => void;
  settings: AxisSettings;
  scoring: Scoring;
  problems: string[];
  working: string | null;
  canSave: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const { draft, weights, exceptions } = editing;
  const [newAxis, setNewAxis] = useState<Axis>('subject');
  const [newVerdict, setNewVerdict] = useState<Verdict>('neutral');
  const [newTag, setNewTag] = useState('');
  const [pair, setPair] = useState<PairException>({ subject: '', setting: '', verdict: 'keep' });
  const list = (next: Draft) => onChange({ ...editing, draft: next });
  const weighted = (next: DraftWeights) => onChange({ ...editing, weights: next });
  const axisSelect = (value: Axis, label: string, set: (a: Axis) => void) => (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value as Axis)}>
      <option value="subject">subject</option>
      <option value="setting">setting</option>
      <option value="form">in a tag</option>
    </select>
  );
  const verdictSelect = (axis: Axis, value: Verdict, label: string, set: (v: Verdict) => void) => (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value as Verdict)}>
      {verdictChoices(axis, value).map((v) => <option key={v} value={v}>{v}</option>)}
    </select>
  );
  const named = (id: string) => draft.find((c) => c.id === id)?.label ?? id;
  const ofAxis = (axis: Axis) => draft.filter((c) => c.axis === axis);
  const tags = draftTags(draft);
  return (
    <div className="clutter-editor">
      <Info>Edits count only once saved and applied (the lab measures against what is applied): Save shows what they do, to apply or go back to; Discard drops them.</Info>
      <div className="buttons clutter-clear-weights">
        <button onClick={() => weighted({ categoryWeights: {}, descriptionWeights: {}, margins: {} })}>Reset weights and minimum leads to zero</button>
      </div>
      <datalist id="clutter-tags">
        {tags.map((tag) => <option key={tag} value={tag} />)}
      </datalist>
      {draftSections(draft, AXIS_HEADINGS).map((section) => (
        <details key={section.key} className="clutter-axis-part">
          <summary className="clutter-axis-heading">{section.title}</summary>
          {section.categories.length === 0 && <p className="muted small">None yet: add one with Add at the bottom, choosing “{section.axis}”.</p>}
          {section.categories.map((c) => (
            <Collapsible key={c.id} heading={draftHeading(c)} kind={c.verdict === 'clutter' ? 'clutter' : c.verdict === 'keep' ? 'counterweight' : 'neutral'} startOpen={c.descriptions.length === 0} closedNote={c.descriptions.map((d) => d.text).join(' · ')}>
              <div className="clutter-tuning-head">
                <input type="text" className="clutter-edit-label" aria-label="Category name" value={c.label} onChange={(e) => list(renameCategory(draft, c.id, e.target.value))} />
                {axisSelect(c.axis, `${c.label} is a`, (a) => list(setAxis(draft, c.id, a)))}
                {c.axis === 'form' && (
                  <label className="small">tag <CommitField list="clutter-tags" className="clutter-edit-tag" label={`${c.label}'s tag`} value={c.tag ?? ''} onCommit={(text) => list(setTag(draft, c.id, text))} /></label>
                )}
                {verdictSelect(c.axis, c.verdict, `${c.label}'s verdict`, (v) => list(setVerdict(draft, c.id, v)))}
                <label className="small" title="Without a face the face model finds (and the face vote's checks pass), it drops out for that photo">
                  <input type="checkbox" checked={c.needsFace} onChange={(e) => list(setNeedsFace(draft, c.id, e.target.checked))} /> needs a face
                </label>
                <label className="small">weight <OptionalNumber value={weights.categoryWeights[c.id]} label={`${c.label} weight`} placeholder="0" onChange={(w) => weighted({ ...weights, categoryWeights: withWeightOrNone(weights.categoryWeights, c.id, w) })} /></label>
                <label className="small">minimum lead <OptionalNumber value={weights.margins[c.id]} label={`${c.label} minimum lead`} placeholder={String(settings[c.axis].margin)} onChange={(m) => weighted({ ...weights, margins: withLead(weights.margins, c.id, m) })} /></label>
                <button aria-label={`Remove ${c.label}`} onClick={() => list(removeCategory(draft, c.id))}>Remove</button>
              </div>
              <div className="clutter-edit-descriptions">
                {c.descriptions.map((d, i) => (
                  <div key={`${i} ${d.was ?? ''}`} className="clutter-edit-description">
                    <OptionalNumber value={weights.descriptionWeights[d.text]} label={`${d.text} weight`} placeholder="0" onChange={(w) => weighted({ ...weights, descriptionWeights: withWeightOrNone(weights.descriptionWeights, d.text, w) })} />
                    <input type="text" aria-label="Description" value={d.text} onChange={(e) => onChange({ ...editing, draft: rewordDescription(draft, c.id, i, e.target.value), weights: weightReworded(weights, d.text, e.target.value) })} />
                    <select aria-label={`Move “${d.text}” to`} value="" onChange={(e) => list(moveDescription(draft, c.id, i, e.target.value))}>
                      <option value="" disabled>Move to…</option>
                      {draft.filter((o) => o.id !== c.id).map((o) => <option key={o.id} value={o.id}>{o.label} ({o.axis})</option>)}
                    </select>
                    <button aria-label={`Remove “${d.text}”`} onClick={() => list(removeDescription(draft, c.id, i))}>×</button>
                  </div>
                ))}
                <AddField label="Add description" placeholder="a new description" onAdd={(text) => list(addDescription(draft, c.id, text))} />
              </div>
            </Collapsible>
          ))}
        </details>
      ))}
      <div className="clutter-tuning-category">
        <AddField label="Add" placeholder="a new category's name" onAdd={(label) => list(addAxisCategory(draft, label, newAxis, newVerdict, newTag))}>
          {axisSelect(newAxis, 'The new one is a', setNewAxis)}
          {verdictSelect(newAxis, newVerdict, "The new one's verdict", setNewVerdict)}
          {newAxis === 'form' && <input type="text" list="clutter-tags" className="clutter-edit-tag" aria-label="The new one's tag" placeholder="its tag" value={newTag} onChange={(e) => setNewTag(e.target.value)} />}
        </AddField>
      </div>
      <details className="clutter-axis-part">
        <summary className="clutter-axis-heading">Exceptions: what one exact pair comes to</summary>
        {exceptions.length === 0 && <p className="muted small">None yet.</p>}
        {exceptions.map((e, i) => (
          <div key={`${e.subject} ${e.setting}`} className="clutter-edit-description">
            <span className="small">{named(e.subject)} in {named(e.setting)} →</span>
            <select aria-label="The pair's verdict" value={e.verdict} onChange={(ev) => onChange({ ...editing, exceptions: exceptions.map((x, j) => (j === i ? { ...x, verdict: ev.target.value as 'clutter' | 'keep' } : x)) })}>
              <option value="clutter">clutter</option>
              <option value="keep">keep</option>
            </select>
            <button aria-label="Remove the exception" onClick={() => onChange({ ...editing, exceptions: exceptions.filter((_, j) => j !== i) })}>×</button>
          </div>
        ))}
        <div className="clutter-add">
          <select aria-label="Subject" value={pair.subject} onChange={(e) => setPair({ ...pair, subject: e.target.value })}>
            <option value="" disabled>Subject…</option>
            {ofAxis('subject').map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <span className="small">in</span>
          <select aria-label="Setting" value={pair.setting} onChange={(e) => setPair({ ...pair, setting: e.target.value })}>
            <option value="" disabled>Setting…</option>
            {ofAxis('setting').map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <select aria-label="Verdict" value={pair.verdict} onChange={(e) => setPair({ ...pair, verdict: e.target.value as 'clutter' | 'keep' })}>
            <option value="clutter">clutter</option>
            <option value="keep">keep</option>
          </select>
          <button disabled={pair.subject === '' || pair.setting === ''} onClick={() => onChange({ ...editing, exceptions: [...exceptions, pair] })}>Add exception</button>
        </div>
      </details>
      {/* For every part above, not only the exceptions: set apart by a rule across the whole list. */}
      <div className="clutter-edit-footer">
        {problems.map((p) => <p key={p} className="warn small">{p}</p>)}
        {!canSave && <p className="muted small">Save works once the library is read: new words need the AI model.</p>}
        {working && <p className="working" role="status"><span className="spinner-inline" />{working}</p>}
        <div className="buttons">
          <button className="primary" disabled={!edited || !canSave || working !== null} onClick={onSave}>Save categories…</button>
          <button disabled={!edited || working !== null} onClick={onDiscard}>Discard</button>
          <span className="muted small">{edited ? 'Edits to the categories not applied yet.' : 'No edits: change anything in the categories, then Save.'}</span>
        </div>
      </div>
    </div>
  );
}
