import {notFound} from 'next/navigation';
import {publicQuotaCell} from '@/lib/trials/public-quota-cell';
import {ResumeQuotaCell} from './resume-client';

export const metadata={robots:{index:false,follow:false},referrer:'no-referrer'};

export default async function ResumeQuotaCellPage({params}:{params:Promise<{packId:string;sessionId:string}>}) {
 const {packId,sessionId}=await params;
 if(!publicQuotaCell(packId)||!/^[A-Za-z0-9_-]{16,40}$/.test(sessionId))notFound();
 return <ResumeQuotaCell path={`/trials/rooms/${encodeURIComponent(packId)}/sessions/${sessionId}`}/>;
}
