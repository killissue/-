import {useIsMutating,useMutation,useQueryClient} from "@tanstack/react-query";
import {api} from "../api";

// The local client already processes the server's invalidation event.
export function useBatchAcceptance(onSuccess:()=>void,onError:(error:Error)=>void){
  const client=useQueryClient();
  const mutationKey=["acceptRunBatch"];
  const mutation=useMutation({
    mutationKey,
    mutationFn:({run_id,batch_id}:{run_id:number;batch_id:string})=>api.acceptRunBatch({run_id,batch_id}),
    onSuccess,onError,
  });
  const pending=useIsMutating({mutationKey})>0;
  function submit(runId:number,batchId:string){
    // React can receive two clicks before the disabled state has rendered.
    if(client.isMutating({mutationKey}))return;
    mutation.mutate({run_id:runId,batch_id:batchId});
  }
  return {pending,submit};
}
