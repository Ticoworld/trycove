import Link from 'next/link';
import {notFound} from 'next/navigation';
import {ckbWorkbenchAccess} from './access';
import {CkbWorkbench} from './workbench';

export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false},referrer:'no-referrer'};

export default async function CkbWorkbenchPage({params}:{params:Promise<{packId:string;sessionId:string}>}) {
  const {packId,sessionId}=await params;
  const access=await ckbWorkbenchAccess(packId,sessionId);
  if (!access) notFound();
  const room='/trials/rooms/'+encodeURIComponent(packId)+'/sessions/'+encodeURIComponent(sessionId);
  return <main className="page-shell stack">
    <Link href={room}>Back to Trial Room</Link>
    <h1>CKB workbench</h1>
    <p>Inspect a funded cell, build an ordinary CKB transfer and verify what the private chain commits.</p>
    <CkbWorkbench endpoint={room+'/ckb/api'} completed={access.completed}/>
  </main>;
}
