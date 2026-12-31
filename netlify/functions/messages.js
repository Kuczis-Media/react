'use strict';
const {mutationGuard,parseJsonBody,requireCourseAccess,responseForFailure,json}=require('../admin-common');
const {getProgressStore}=require('../progress-storage');
const messages=require('../messages');

exports.handler=async (event={},context={})=>{
  if (event.httpMethod!=='POST') return json({error:'METHOD_NOT_ALLOWED'},405,{Allow:'POST'});
  const guard=mutationGuard(event,{maxBodyBytes:32000});
  if (!guard.ok) return responseForFailure(guard);
  const auth=await requireCourseAccess(event,context);
  if (!auth.ok) return responseForFailure(auth);
  const body=parseJsonBody(event);
  if (!body.ok) return responseForFailure(body);
  if (body.value.owner!==auth.userId) return json({error:'ACCOUNT_CHANGED'},403);
  try {
    return json(await messages.handle(getProgressStore(),auth,body.value));
  } catch (error) {
    if (error.code==='LIMIT_REACHED') return json({error:error.code,quota:error.quota},429);
    if (error.code==='PROGRESS_CONFLICT') return json({error:'CONFLICT'},409);
    if (error.status>=400 && error.status<500) return json({error:error.code||'NOT_AVAILABLE'},error.status);
    return json({error:'MESSAGES_UNAVAILABLE'},503);
  }
};
