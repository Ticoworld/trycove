import Link from 'next/link';
import {declarations} from '../../lib/declarations';

export async function BuilderDeclarations({projectId, testingOnly = false}: {projectId?: string; testingOnly?: boolean}) {
  const items = await declarations(projectId,testingOnly);
  if (!items.length) return null;
  return <section className="section team-says">
    <h2>{testingOnly ? 'What teams want tested' : 'What the team says'}</h2>
    <p>Written by the team. We haven’t checked it.</p>
    <ul>{items.map(item => <li key={item.id}>
      <span>{item.kind==='testing-need'?'Wants testers':item.kind==='product-need'?'Needs':'Can offer'}</span>
      <div>{!projectId && <Link href={'/projects/' + encodeURIComponent(item.projectId)}>{item.product}</Link>}
      <p>{item.content}</p>{item.prerequisites && <p className="form-note">{item.prerequisites}</p>}</div>
    </li>)}</ul>
  </section>;
}
