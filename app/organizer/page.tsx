import {authConfigured} from '../../lib/neon-auth';
import Link from 'next/link';
import {hasOrganizerSession} from '../../lib/organizer-auth';
import {signInOrganizer,signOutOrganizer} from './actions';
import {PendingButton} from './trial-packs/pending-button';
export const dynamic='force-dynamic';
function safeReturn(value:string){return value.startsWith('/')&&!value.startsWith('//')&&!value.startsWith('/\\')?value:'/results'}
export default async function OrganizerPage({searchParams}:{searchParams:Promise<{return?:string;error?:string}>}){
 const query=await searchParams,returnTo=safeReturn(query.return??'/results'),authorized=await hasOrganizerSession(),enabled=Boolean(process.env.TRYCOVE_WRITE_KEY);
 return <section className="work-top">
  <h1>{authorized?'Organizer':'Organizer sign in'}</h1>
  <p>Review connections and trials, and publish approved reports. You can’t see testers’ private sessions from here.</p>
  {authorized?<>
   <div className="bar"><Link className="button" href="/organizer/connections">Connections</Link><Link className="button" href="/organizer/trial-packs">Trials</Link><Link className="button" href="/organizer/feedback">Feedback</Link><Link className="button secondary" href={returnTo}>Back to where I was</Link></div>
   <form action={signOutOrganizer}><input type="hidden" name="returnTo" value={returnTo}/><PendingButton label="Sign out" pendingLabel="Signing out…" secondary/></form>
  </>:authConfigured()?<Link className="button" href="/account">Sign in with your organizer account</Link>
  :enabled?<form action={signInOrganizer} className="stack"><input type="hidden" name="returnTo" value={returnTo}/><label htmlFor="organizer-key">Organizer key</label><input id="organizer-key" name="key" type="password" autoComplete="current-password" required/><PendingButton label="Sign in" pendingLabel="Checking…"/>{query.error==='invalid'&&<p role="alert">That key did not match. Check it and try again.</p>}</form>
  :<p>Organizer sign-in is not configured right now.</p>}
 </section>;
}
