import {and,desc,eq,inArray} from 'drizzle-orm';
import {db} from '../../lib/db';
import {projects,sourceRecords} from '../../lib/schema';
import {qualifiedCatalogCondition} from '../../lib/qualified-map';
import {CkbDappsProjectSchema,safeHttpUrl} from '../../lib/sources/ckbdapps-json';

export type RelationshipProfile={id:string;name:string;logo?:string;visible:boolean};
export async function relationshipProfiles(ids:string[]):Promise<Map<string,RelationshipProfile>>{
 const unique=[...new Set(ids.filter(Boolean))];if(!unique.length)return new Map();
 const [all,visible,sources]=await Promise.all([
  db.select({id:projects.id,name:projects.name}).from(projects).where(inArray(projects.id,unique)),
  db.select({id:projects.id}).from(projects).where(and(inArray(projects.id,unique),qualifiedCatalogCondition())),
  db.select().from(sourceRecords).where(and(inArray(sourceRecords.projectId,unique),eq(sourceRecords.source,'CKBdapps JSON'))).orderBy(desc(sourceRecords.observedAt)),
 ]);
 const visibleIds=new Set(visible.map(p=>p.id));const latest=new Map<string,typeof sources[number]>();for(const source of sources)if(!latest.has(source.projectId))latest.set(source.projectId,source);
 return new Map(all.map(project=>{
  let logo:string|undefined;const record=latest.get(project.id);if(record){try{const parsed=CkbDappsProjectSchema.safeParse((JSON.parse(record.raw) as {record?:unknown}).record);const url=parsed.success?safeHttpUrl(parsed.data.logo):undefined;if(url?.startsWith('https://'))logo=url}catch{}}
  return [project.id,{...project,logo,visible:visibleIds.has(project.id)}] as const;
 }));
}
