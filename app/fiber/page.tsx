import {notFound} from 'next/navigation';
import {FiberPlayground} from './fiber-playground';

export const dynamic = 'force-static';

export default function FiberPage() {
  if (process.env.NODE_ENV==='production' && process.env.TRYCOVE_STANDALONE_FIBER_PREVIEW!=='1') notFound();
  return <main className="page-shell"><FiberPlayground /></main>;
}
