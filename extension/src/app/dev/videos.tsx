// Developer tool: what this library's videos add up to (count, length, size, storage), to answer
// milestone 5's "check first" in docs/cleanup-roadmap.md (videos/survey.ts). Only read requests;
// nothing is saved and nothing is trashed from here.

import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { accountLabel } from '../shared/jobView';
import { runPageOp } from '../shared/pageOps';
import { useAccount } from '../ui/hooks';
import { surveyProblem, surveyVideos, surveyView, type SurveyProblem, type SurveyRow, type SurveyView } from '../videos/survey';

function Rows({ rows, first }: { rows: SurveyRow[]; first: string }) {
  return (
    <table className="counts calibration-table">
      <thead><tr><th>{first}</th><th>Videos</th><th>Length</th><th>Size</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label}>
            <td>{r.label}</td>
            <td className="mono num">{r.videos}</td>
            <td className="mono num">{r.length}</td>
            <td className="mono num">{r.size}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Videos() {
  const { answer } = useAccount();
  const account = answer?.account?.fingerprint ?? null;
  const [view, setView] = useState<SurveyView | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [problem, setProblem] = useState<SurveyProblem | null>(null);

  const survey = async () => {
    if (account === null) return;
    setView(null);
    setProblem(null);
    setProgress('Reading the library…');
    try {
      setView(surveyView(await surveyVideos({ run: (op, params) => runPageOp(account, op, params), account, onProgress: setProgress })));
    } catch (error) {
      setProblem(surveyProblem(error));
    } finally {
      setProgress(null);
    }
  };

  return (
    <main className="review calibration">
      <header>
        <h1>Photo Cleaner <span className="muted">/ videos (developer tool)</span></h1>
        <p className="account mono">{account ? accountLabel(account, answer?.account?.email ?? null) : 'No account yet: open Google Photos'}</p>
        <p className="muted">
          Reads the whole library listing again for each video's length, then asks Google for the file size of every video. Only reads: nothing is saved
          and nothing in the library is changed. Keep a Google Photos tab open while it works.
        </p>
      </header>
      <section className="card">
        <div className="buttons"><button className="primary" disabled={progress !== null || account === null} onClick={() => void survey()}>Count the videos</button></div>
        {progress && <p className="working" role="status"><span className="spinner-inline" />{progress}</p>}
        {problem && (
          <>
            <p className="warn">{problem.text}</p>
            {problem.details.map((line) => <p key={line} className="mono small">{line}</p>)}
          </>
        )}
      </section>
      {view && (
        <>
          <section className="card">
            <h2>All videos</h2>
            <div className="report-lines">{view.lines.map((line) => <p key={line} className="mono">{line}</p>)}</div>
            <Rows rows={view.storageRows} first="Storage" />
            <Rows rows={view.ownerRows} first="Whose upload: storage" />
          </section>
          <section className="card">
            <h2>By length</h2>
            <Rows rows={view.lengthRows} first="Length" />
          </section>
          <section className="card">
            <h2>The {view.largest.length} largest</h2>
            <table className="counts calibration-table">
              <thead><tr><th>#</th><th>Size</th><th>Length</th><th>Width × height</th><th>Taken</th><th>Storage</th><th>Whose</th></tr></thead>
              <tbody>
                {view.largest.map((v) => (
                  <tr key={v.mediaKey}>
                    <td className="mono num"><a href={`https://photos.google.com/photo/${v.mediaKey}`} target="_blank" rel="noreferrer">{v.rank}</a></td>
                    <td className="mono num">{v.size}</td>
                    <td className="mono num">{v.length}</td>
                    <td className="mono num">{v.dimensions}</td>
                    <td>{v.taken}</td>
                    <td className="small">{v.storage}</td>
                    <td className="small">{v.owner}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card">
            <h2>Same length</h2>
            <div className="report-lines">{view.sameLengthLines.map((line) => <p key={line} className="mono">{line}</p>)}</div>
            {view.commonLengths.length > 0 && <Rows rows={view.commonLengths} first="Lengths shared most" />}
          </section>
          <section className="card">
            <h2>Structure of Google's file info answer</h2>
            <p className="muted small">The first answer, without its values (kinds and lengths of text, small codes), for docs/connector-findings.md.</p>
            <p className="mono small">{view.infoShape}</p>
            <p className="muted small">Its first row, whole (lists up to 64 entries):</p>
            <p className="mono small">{view.infoRowShape}</p>
          </section>
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Videos />);
