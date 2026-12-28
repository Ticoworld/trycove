import {recordRecoveryHealth,recoverTrialWallets} from '../lib/trials/wallet-recovery';

async function main(){
  if((!process.env.DATABASE_URL && process.env.TRYCOVE_RECOVERY_LOCAL_FIXTURE!=='1')||
    !/^[a-f0-9]{64}$/i.test(process.env.TRYCOVE_MANAGED_WALLET_KEY||''))
    throw Error('An authorized recovery database and wallet vault are required');
  const poolScope=process.env.TRYCOVE_RECOVERY_POOL_ID;
  if(poolScope&&!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(poolScope))
    throw Error('Invalid scoped recovery pool');
  const {results,healthy}=await recoverTrialWallets(poolScope);
  for(const result of results)console.log('Pudge wallet recovery',result);
  if(results.includes('failed'))process.exitCode=1;
  if(poolScope&&!await recordRecoveryHealth(poolScope,healthy))process.exitCode=1;
}

void main().then(()=>process.exit(process.exitCode??0)).catch(()=>{
  console.error('Pudge wallet recovery stopped.');process.exit(1);
});
