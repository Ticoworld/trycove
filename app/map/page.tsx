import {isQualifiedHistorical} from '../../lib/qualified-map';
import {getProblemMapOverview} from '../../lib/problem-map-data';
import {PROBLEM_DOMAINS} from '../../lib/problem-map';
import {declarations} from '../../lib/declarations';
import {getCoveData} from '../../lib/chart/data';
import {ChartLayers} from '../components/chart-art';
import {BuilderDeclarations} from '../components/builder-declarations';
import {MapExplorer} from './world-explorer';
import {publicPageMetadata} from '../metadata';
import './world.css';

export const dynamic='force-dynamic';
export const metadata=publicPageMetadata(
 'Map',
 'See what people have built on CKB, by what it is for.',
);

export default async function ProblemMapPage(){
 const [overview,cove]=await Promise.all([getProblemMapOverview(),getCoveData(),declarations(undefined,false)]);
 const products=overview.projects.map(project=>({id:project.id,name:project.name,description:project.description,sourceUrl:project.sourceUrl,revision:project.revision,historical:isQualifiedHistorical(project.id),memberships:[...(overview.memberships.get(project.id)?.entries()??[])].map(([slug,evidence])=>({slug,evidence}))}));
 const domains=PROBLEM_DOMAINS.map(({slug,title,summary})=>({slug,title,summary}));
 return <div className="map-page bleed">
  <h1 className="sr-only">Map of products built on CKB</h1>
  <MapExplorer domains={domains} products={products} trials={cove.trials.map(({id,productId,name})=>({id,productId,name}))}>
   <ChartLayers counts={cove.counts} id="map"/>
  </MapExplorer>
  <div className="map-declarations"><BuilderDeclarations/></div>
 </div>;
}
