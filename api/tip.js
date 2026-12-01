const {askGemini, sendError} = require('../lib/gemini');
const {TIP_SYSTEM, tipPrompt} = require('../lib/prompts');

module.exports = async (request, response)=>{
  if(request.method !== 'POST'){
    response.setHeader('Allow', 'POST');
    response.status(405).json({error:'Method tidak diizinkan.'});
    return;
  }
  const {topic, score, total} = request.body || {};
  if(
    typeof topic !== 'string' ||
    !topic.trim() ||
    topic.length > 120 ||
    !Number.isInteger(score) ||
    !Number.isInteger(total) ||
    total < 1 ||
    score < 0 ||
    score > total
  ){
    response.status(400).json({error:'Data hasil kuis tidak valid.'});
    return;
  }

  try{
    const tip = await askGemini(
      TIP_SYSTEM,
      tipPrompt(topic.trim(), score, total)
    );
    response.status(200).json({tip:tip.trim()});
  }catch(error){
    sendError(response, error);
  }
};
