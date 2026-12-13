export type Values = Record<string, any>;
export type Candidate = {start:number; end:number; type:string};
export type Outcome = {text?:string; candidates?:Candidate[]};
export function serve(task: (rank:number, values:Values) => string | Outcome | Promise<string | Outcome>) {
  self.onmessage = async ({data}) => {
    try {
      const value = await task(data.rank, data.values);
      self.postMessage({result: typeof value === 'string' ? {text:value} : value});
    } catch (error) {
      self.postMessage({error:error instanceof Error ? error.message : 'This input could not be processed.'});
    }
  };
}
