import {TrailBar} from '../../../components/trail-bar';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {publicConnectionCopies} from '../../../../lib/public-connections';
import {validHttpsUrl} from '../../../../lib/handoffs';
import {publicPageMetadata} from '../../../metadata';
import styles from '../../../opportunities/connections.module.css';

export const dynamic='force-dynamic';

export async function generateMetadata({params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 const copy=(await publicConnectionCopies()).find(row=>row.opportunity_id===id);
 return copy?publicPageMetadata(copy.public_title,copy.public_summary):publicPageMetadata('CKB project connection','Review source-backed information about a documented project need or possible connection.');
}

export default async function Reviewed({params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 const copy=(await publicConnectionCopies()).find(row=>row.opportunity_id===id);
 if(!copy)notFound();
 const source=validHttpsUrl(copy.public_source_url);
 const kind=copy.public_kind==='need'?'A need':copy.public_kind==='proposal'?'An idea':'Already working together, per the source';
 return <><TrailBar href="/opportunities">Help wanted</TrailBar><div className={styles.one}>
  
  <div className="work-top"><h1>{copy.public_title}</h1><p>{kind}</p></div>
  <div className={styles.about} style={{marginLeft:0}}>
   <p>{copy.public_summary}</p>
   {source&&<a className="button secondary" href={source} target="_blank" rel="noreferrer">Read the source</a>}
   <p className={styles.note}>An organizer wrote this from the source.{copy.public_kind==='need'||copy.public_kind==='proposal'?' Nobody has agreed to anything yet.':''}</p>
  </div>
 </div></>;
}
