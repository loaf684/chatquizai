const {askGemini, parseQuestions, sendError} = require('../lib/gemini');
const {QUESTION_COUNTS, DIFFICULTIES, questionSystem, questionPrompt} = require('../lib/prompts');

module.exports = async (request, response)=>{
  if(request.method !== 'POST'){
    response.setHeader('Allow', 'POST');
    response.status(405).json({error:'Method tidak diizinkan.'});
    return;
  }
  const {topic, count = 5, difficulty = 'Sedang'} = request.body || {};
  if(
    typeof topic !== 'string' ||
    !topic.trim() ||
    topic.length > 120 ||
    !QUESTION_COUNTS.includes(count) ||
    !DIFFICULTIES.includes(difficulty)
  ){
    response.status(400).json({error:'Pilih topik, jumlah soal 5/10/15, dan tingkat kesulitan yang tersedia.'});
    return;
  }

  try{
    const content = await askGemini(
      questionSystem(count, difficulty),
      questionPrompt(topic.trim(), count, difficulty),
      true
    );
    response.status(200).json({questions:parseQuestions(content, count)});
  }catch(error){
    sendError(response, error);
  }
};
