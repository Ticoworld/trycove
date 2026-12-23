import {notFound} from 'next/navigation';
import {scenarioPreviewAccess} from '@/lib/trials/scenario-preview-access';
import {KhieProbe} from './probe';
export const dynamic='force-dynamic';
export default async function Page() {
  if (process.env.NODE_ENV==='production' && !await scenarioPreviewAccess()) notFound();
  return <main className="page-shell"><KhieProbe /></main>;
}
