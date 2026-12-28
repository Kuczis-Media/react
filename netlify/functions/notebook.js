'use strict';
const {mutationGuard,parseJsonBody,requireCourseAccess,responseForFailure,json}=require('../admin-common');
const storage=require('../progress-storage');
const book=require('../notebook');

exports.handler=async (event={},context={})=>{
  if (event.httpMethod!=='POST') return json({error:'METHOD_NOT_ALLOWED'},405);
  const guard=mutationGuard(event,{maxBodyBytes:2800000});
  if (!guard.ok) return responseForFailure(guard);
  const auth=await requireCourseAccess(event,context);
  if (!auth.ok) return responseForFailure(auth);
  const body=parseJsonBody(event);
  if (!body.ok) return responseForFailure(body);
  if (body.value.owner!==auth.userId) return json({error:'ACCOUNT_CHANGED'},403);
  try {
    const ctx=await book.context(storage.getProgressStore(),auth);
    return json(await book.handle(ctx,body.value));
  } catch (error) {
    const code=/^[A-Z_]{1,80}$/.test(error.code||'')?error.code:'NOTEBOOK_UNAVAILABLE';
    const status=error.status>=400 && error.status<600?error.status:code==='PROGRESS_CONFLICT'?409:503;
    return json({error:code},status);
  }
};
