import {deriveTrialTitle} from '../../../lib/trials/trial-title';

export type PreviewModel = {
  product: string;
  title?: string;
  summary: string;
  app: {name: string; url: string; network: string; version: string};
  request?: {text: string; note: string; sourceUrl?: string};
  prerequisites: string[];
  safety: string[];
  tasks: {id: string; title: string; instructions: string; expectedOutcome?: string; observe: string[]}[];
  access?: string;
};

const clean = (items: string[]) => items.map(item => item.trim()).filter(Boolean);

/** What a tester will actually be asked to read, in the order they will read it. */
export function TrialPreview({model, label = 'What testers will see', hideTitle = false}: {model: PreviewModel; label?: string; hideTitle?: boolean}) {
  const title = model.title?.trim() || deriveTrialTitle(model.summary, model.product || 'Untitled trial');
  const prerequisites = clean(model.prerequisites);
  const safety = clean(model.safety);
  return <article className="tw-preview" aria-label={label}>
    <p className="tw-preview-label">{label}</p>
    {!hideTitle && <h2 className="tw-preview-title">{title}</h2>}
    <p className="tw-preview-meta" style={hideTitle ? {marginTop: 0} : undefined}>
      {model.product || 'No product chosen'}
      {model.app.network && <> · {model.app.network}</>}
      {model.app.version && <> · {model.app.version}</>}
    </p>
    {model.summary && model.summary.trim().replace(/[.…\s]+$/, '') !== title.replace(/[.…\s]+$/, '') && <p className="tw-preview-summary">{model.summary}</p>}
    {model.request?.text && <blockquote className="tw-preview-request">
      <p>{model.request.text}</p><footer>{model.request.note}</footer>
    </blockquote>}

    <section className="tw-preview-block tw-preview-prep">
      <h3>Before you start</h3>
      {prerequisites.length ? <ul>{prerequisites.map((item, index) => <li key={index}>{item}</li>)}</ul>
        : <p className="tw-quiet">Nothing needed.</p>}
      {model.access && <p className="tw-preview-access"><strong>Managed access:</strong> {model.access}</p>}
    </section>

    <section className="tw-preview-block tw-preview-safe">
      <h3>Stay safe</h3>
      {safety.length ? <ul>{safety.map((item, index) => <li key={index}>{item}</li>)}</ul>
        : <p className="tw-quiet">None yet.</p>}
    </section>

    <section className="tw-preview-block">
      <h3>The steps</h3>
      <ol className="tw-preview-steps">
        {model.tasks.map((task, index) => {
          const observe = clean(task.observe);
          return <li key={task.id}>
            <span className="tw-step-no" aria-hidden="true">{index + 1}</span>
            <div>
              <strong>{task.title.trim() || `Step ${index + 1}`}</strong>
              <p>{task.instructions.trim() || <span className="tw-quiet">Instructions not written yet.</span>}</p>
              {task.expectedOutcome && <p><strong>Expected:</strong> {task.expectedOutcome}</p>}
              {observe.length > 0 && <div className="tw-preview-report"><span>Then report</span><ul>{observe.map((item, i) => <li key={i}>{item}</li>)}</ul></div>}
            </div>
          </li>;
        })}
      </ol>
    </section>
    {model.app.url && <p className="tw-preview-go"><a href={model.app.url} target="_blank" rel="noreferrer">Open {model.app.name || 'the app'} ↗</a></p>}
  </article>;
}
