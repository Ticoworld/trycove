import {notFound} from 'next/navigation';
import {scenarioPreviewAccess} from '@/lib/trials/scenario-preview-access';
import {KhieControlSlot} from './khie-control-slot';

export const dynamic='force-dynamic';
export default async function Page() {
  if (process.env.NODE_ENV==='production' && !await scenarioPreviewAccess()) notFound();
  return <main className="page-shell"><KhieControlSlot /></main>;
}
