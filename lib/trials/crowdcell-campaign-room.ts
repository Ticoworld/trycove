import {DraftSchema} from './room-definitions';
import {crowdCellCreationLimits as limits} from './crowdcell-campaign-policy';

/** CrowdCell stores text as UTF-8, where a Chinese character takes three bytes. */
const textLimit=(bytes:number)=>`Up to ${bytes} letters, or ${Math.floor(bytes/3)} in Chinese`;
const applicationUrl='https://crowdcell.vercel.app/campaigns/new';

/** What a tester needs beside the live app. It follows the current policy, so older published copies of the room show it too. */
export const crowdCellGuide={
  launchUrl:applicationUrl,
  connect:['Connect Wallet','Khie','Tap to copy pairing code'],
  blank:'Dark, empty page? Reload it. If that doesn’t help, switch between Wi-Fi and mobile data.',
  sample:'Live Trycove test of the CrowdCell campaign flow on Pudge testnet.',
  fields:[['Title',textLimit(limits.titleBytes)],['Description',textLimit(limits.descriptionBytes)],
    ['Category','Any'],['Vellum identity','Skip it'],['Goal','100 CKB'],['Deadline','About two hours from now']] as [string,string][],
};

export function crowdCellCampaignDraft(availability:'available'|'unavailable'='unavailable'){
  return DraftSchema.parse({
    id:'crowdcell-campaign-creation',productId:'crowdcell',
    description:'Create a real CrowdCell campaign on Pudge with a prepared Trycove wallet.',
    application:{name:'CrowdCell',url:applicationUrl,network:'Pudge testnet',version:'Live CrowdCell app'},
    readiness:{wallet:'mobile-wallet',walletName:'Khie',devices:['desktop','mobile'],availability,pudge:true},
    preparedResource:{walletOnly:true,assignOnStart:true,transactionPolicy:'crowdcell-create',allocationMinutes:90,
      launchLabel:'Open CrowdCell',description:'Trycove funds a private testnet wallet for one campaign. Keep this tab available for approvals and your receipt.'},
    request:{kind:'builder-declared',text:'Trycove organizer trial of the public CrowdCell campaign creation flow.'},
    prerequisites:[],
    tasks:[
      {id:'connect',title:'Connect the prepared wallet',instructions:'Open CrowdCell and choose Connect Wallet, then Khie. Copy the application pairing code from CrowdCell. In Trycove, open “Pair a compatible CKB application,” paste the code under “Application pairing code,” and choose “Pair from Trycove.” Then approve the connection here.',
        observe:['Whether you could find Khie','Whether switching between Trycove and CrowdCell was clear']},
      {id:'create',title:'Create a test campaign',
        instructions:`Use a test title up to ${limits.titleBytes} UTF-8 bytes and a description up to ${limits.descriptionBytes} bytes. Pick a category, skip Vellum identity, set a goal of 100 CKB and choose a deadline about two hours ahead. Use short plain-text values, since emoji and accented characters can count as multiple bytes. Submit in CrowdCell and return here to approve once.`,
        observe:['Whether CrowdCell explained the deposit','Whether the form or approval screen made it clear what would happen']},
      {id:'receipt',title:'Open the verified campaign',
        instructions:'Wait for the Pudge receipt in Trycove. If CrowdCell needs time to index the campaign, retry the campaign link from your receipt. Share optional feedback about any point where you had to guess what to do.',
        observe:['How long the receipt took to appear','Whether the campaign opened from the saved receipt']},
    ],
    safety:['Use Pudge testnet and label your campaign as a test. Published campaign metadata is public on chain.',
      'Keep this private Trycove session. After recovery, use it to save the separate creator wallet key for later campaign management.'],
  });
}
