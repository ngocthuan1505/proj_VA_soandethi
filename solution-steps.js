// Chỉ dùng lời giải chi tiết đã có, không đổi nhãn cho bản tóm tắt.
export function hasSavedAnswer(question){
 if(!question)return false;
 if(question.type==='essay')return Boolean(String(question.explanation||'').trim()||detailedSolutionSteps(question).length);
 if(question.answerKnown===false)return false;
 if(question.type==='short')return Boolean(String(question.answerText??question.answer??'').trim());
 if(question.type==='truefalse'){
  const values=question.truthValues?.length?question.truthValues:question.answer;
  return Array.isArray(values)&&values.length===4&&values.every(value=>typeof value==='boolean');
 }
 return Number.isInteger(question.answer)&&question.answer>=0&&question.answer<(question.options?.length||4);
}
export function needsAnswerOrSolution(question){return !hasSavedAnswer(question)||!detailedSolutionSteps(question).length;}
export function detailedSolutionSteps(question){
 const normalize=text=>String(text||'').replace(/(?:Bước\s*\d+\s*[:.)-]?|[$\s*#])/giu,'').toLocaleLowerCase();
 const steps=Array.isArray(question?.solutionSteps)?question.solutionSteps.map(s=>String(s||'').trim()).filter(Boolean):[];
 if(!steps.length||new Set(steps.map(normalize)).size!==steps.length)return [];
 const summary=normalize(question?.explanation);
 if(summary&&(steps.some(s=>normalize(s)===summary)||normalize(steps.join(''))===summary))return [];
 return steps;
}
