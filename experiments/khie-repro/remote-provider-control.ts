import {qualificationWallet,withTrycoveKhie} from './qualification-khie';
async function main(){
 const relay=process.env.TRYCOVE_KHIE_RELAY_ADDRESS;
 if(!relay)throw new Error('Set an authenticated public relay multiaddr.');
 const signer=await qualificationWallet('phase1-pudge');
 const address=await withTrycoveKhie(signer,()=>false,connector=>connector.getRecommendedAddress(),relay);
 if(address!==await signer.getRecommendedAddress())throw new Error('Wrong paired identity.');
 console.log(JSON.stringify({stage:'remote-khie-identity-verified',address}));
}
void main().catch(error=>{console.error(error);process.exitCode=1;});
