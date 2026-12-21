import {FiberPlayground} from './fiber-playground';

export const dynamic = 'force-static';

export default function FiberPage() {
  return <main className="page-shell"><FiberPlayground /></main>;
}
