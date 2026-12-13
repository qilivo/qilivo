self.onmessage = async ({data:{rank,values}}) => {
  try {
    let result;
    if ([94,153,160,161,184].includes(rank)) result=await (await import('./remaining-text-ai')).aiTask(rank,values);
    else if ([85,90,91,93,114,123,126,131,162].includes(rank)) result=(await import('./remaining-text-web.mjs')).webTool(rank,values);
    else if ([71,74,75,78,79,83,86,104,115,116].includes(rank)) result=(await import('./remaining-text-formats.mjs')).formats(rank,values);
    else {
      const {privacy,localText}=await import('./remaining-text-privacy.mjs');
      result=[127,128,183].includes(rank)?localText(rank,values):privacy(rank,values);
    }
    if(!result)throw new Error('Unavailable operation.');
    self.postMessage({result});
  } catch(e) {self.postMessage({error:e instanceof Error?e.message:'Unable to process this input.'});}
};
