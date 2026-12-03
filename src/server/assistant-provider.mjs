import {HttpError} from './http.mjs';

export const assistantModel='deepseek/deepseek-v4-flash';

export async function assistantCompletion({messages,tools,appUrl,fetcher=fetch,key=process.env.OPENROUTER_API_KEY,
  report=console.info,signal=AbortSignal.timeout(19_000),toolChoice='auto',tokenBudgets=[500,900]}){
  if(!key?.trim())throw new HttpError(503,'Ask Rizal is temporarily unavailable because its AI service is not configured.');
  for(const [attempt,budget] of tokenBudgets.entries()){
    const started=Date.now();
    let response,result;
    try{
      response=await fetcher('https://openrouter.ai/api/v1/chat/completions',{
        method:'POST',signal,
        headers:{authorization:`Bearer ${key.trim()}`,'content-type':'application/json','HTTP-Referer':appUrl,'X-Title':'RizLife Ask Rizal'},
        body:JSON.stringify({model:assistantModel,stream:false,temperature:0.2,max_tokens:budget,reasoning:{enabled:false},
          messages,...(tools?{tools,tool_choice:toolChoice,provider:{require_parameters:true}}:{})})
      });
      result=await response.json().catch(error=>{if(signal.aborted||error?.name==='TimeoutError')throw error;return null;});
    }catch(error){
      const timeout=signal.aborted||error?.name==='TimeoutError';
      const code=error?.cause?.code;
      report('ask-rizal.provider',{outcome:timeout?'timeout':'network',ms:Date.now()-started,...(['ECONNRESET','ECONNREFUSED','ENOTFOUND','EACCES','ETIMEDOUT'].includes(code)?{code}:{})});
      if(timeout)throw new HttpError(504,'Ask Rizal took too long to respond. Please try again.');
      throw new HttpError(502,'Ask Rizal could not reach its AI service. Please try again.');
    }
    const choice=result?.choices?.[0],message=choice?.message;
    const status=!response.ok?response.status:Number(result?.error?.code)||response.status;
    const finish=['stop','length','tool_calls','content_filter','error'].includes(choice?.finish_reason)?choice.finish_reason:'unknown';
    const text=(typeof message?.content==='string'?message.content:Array.isArray(message?.content)?message.content
      .filter(part=>part?.type==='text'&&typeof part.text==='string').map(part=>part.text).join(' '):'').trim();
    const calls=Array.isArray(message?.tool_calls)?message.tool_calls:[];
    const accepted=response.ok&&!result?.error&&!['length','error','content_filter'].includes(finish)&&
      (calls.length?Boolean(tools&&calls.length<=4):Boolean(text)&&finish!=='tool_calls');
    report('ask-rizal.provider',{status,finish,outcome:accepted?'ok':'failed',ms:Date.now()-started,
      ...(Number.isFinite(result?.usage?.prompt_tokens)?{inputTokens:result.usage.prompt_tokens}:{}),
      ...(Number.isFinite(result?.usage?.completion_tokens)?{outputTokens:result.usage.completion_tokens}:{})});
    if(status===401||status===403)throw new HttpError(503,'Ask Rizal’s AI service configuration needs attention.');
    if(status===402)throw new HttpError(503,'Ask Rizal has no available AI service credits.');
    if(status===429)throw new HttpError(429,'The AI service is busy. Please wait a moment and try again.');
    if(accepted)return {text:text.slice(0,1200),calls};
    if(response.ok&&!result?.error&&finish==='length'&&attempt+1<tokenBudgets.length)continue;
    if(finish==='content_filter')throw new HttpError(422,'Ask Rizal could not process that question. Try rephrasing it.');
    throw new HttpError(502,'Ask Rizal could not read the AI service’s reply. Please try again.');
  }
}
