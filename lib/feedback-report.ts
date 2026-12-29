/** Reads the steps out of a saved feedback report. */
type SummaryTask={task:string;outcome:string;note?:string;expected?:string;failureEvidence?:string};
export function reportTasks(content:string):{tasks:SummaryTask[]; trial?:string} {
  try {
    const parsed=JSON.parse(content) as {tasks?:unknown;taskSet?:{id?:unknown;version?:unknown}};
    if(!Array.isArray(parsed.tasks))return {tasks:[]};
    const tasks=parsed.tasks.flatMap(value=>{
      if(!value||typeof value!=='object')return [];
      const item=value as Record<string,unknown>;
      if(typeof item.task!=='string'||typeof item.outcome!=='string')return [];
      return [{task:item.task,outcome:item.outcome,
        note:typeof item.note==='string'?item.note:undefined,
        expected:typeof item.expected==='string'?item.expected:undefined,
        failureEvidence:typeof item.failureEvidence==='string'?item.failureEvidence:undefined}];
    });
    const {id,version}=parsed.taskSet??{};
    return {tasks,trial:typeof id==='string'?id:undefined};
  } catch {return {tasks:[]}}
}
