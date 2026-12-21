import worker from './src/production';
import notices from './notices.json';
export default {
 fetch(request, env, ctx) {return worker.fetch(request,{...env,OPERATOR_NOTICES:notices},ctx)},
 scheduled(event, env, ctx) {return worker.scheduled(event,{...env,OPERATOR_NOTICES:notices},ctx)}
};
