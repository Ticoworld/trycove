import Link from 'next/link';
import {declarations} from '../../lib/declarations';

export async function BuilderDeclarations({projectId, testingOnly = false}: {projectId?: string; testingOnly?: boolean}) {
  const items = await declarations(projectId,testingOnly);
  if (!items.length) return null;
  return <section className="section">
    <h2>{testingOnly ? 'Product team testing requests' : 'Product needs and capabilities'}</h2>
    <p>Shared through an authorized product workspace. These statements are not runtime compatibility findings.</p>
    <div className="grid">{items.map(item => <article key={item.id} className="card">
      <h3>{item.kind==='testing-need'?'Testing request':item.kind==='product-need'?'Product need':'Capability'}</h3>
      {!projectId && <Link href={'/projects/' + encodeURIComponent(item.projectId)}>{item.product}</Link>}
      <p>{item.content}</p>{item.prerequisites && <p><strong>Helpful context:</strong> {item.prerequisites}</p>}
    </article>)}</div>
  </section>;
}
