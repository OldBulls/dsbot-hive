// 只交接需求。这里没有适配器、选源器、调用凭据或可执行的生图建议。
import {must,shape} from './methods.mjs';
export function imageRequest(input){
  try{
    shape(input,['entry','photo']);
    must(['封面','视频首帧','视频尾帧','视觉资产'].includes(input.entry)&&typeof input.photo==='boolean');
    return {entry:input.entry,task:input.photo?'photo':input.entry==='封面'?'cover':'general',
      requireFirstSource:input.entry==='视频尾帧',policy:'subscription-only',executable:false,
      reason:'等待受信宿主核对两家会员、同源约束与实际调用授权'};
  }catch{return {executable:false,reason:'输入不合约'}}
}
