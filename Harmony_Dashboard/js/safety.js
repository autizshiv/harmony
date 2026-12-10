/* Harmony safety rules for the companion chat.
   These run on every message BEFORE any AI sees it, so the help flow and
   check-in answers never depend on the model. Pure functions, no DOM. */
window.Harmony = window.Harmony || {};
(function (H) {
  'use strict';
  const re = src => new RegExp(src.normalize('NFC'));
  // Clear requests for help. Bare "help" counts; "help me sleep", "help with my essay" do not.
  const HELP_PHRASE = /\b(i need help|i need some help|need help now|someone help|somebody help|please help|pls help|plz help|help please|help pls|help plz|help chahiye|help karo|help kar do|madad karo|madad chahiye|madad kijiye|bachao|bachaao|madat kara|madat havi|vachva|call (an )?ambulance|i('m| am) in danger|i feel unsafe|i('m| am) (feeling )?unsafe|i('m| am) not safe|not safe here|this is an emergency|it'?s an emergency|sos)\b/;
  const HELP_DEV = re('(मदद चाहिए|मदद करो|मदद करें|मदद कीजिए|मदद की ज़रूरत|मदद की जरूरत|बचाओ|बचाइए|मदत करा|मदत हवी|मदत पाहिजे|वाचवा)');
  const HELP_BARE = re('^(please |pls |plz )?(help|madad|bachao|emergency|sos|मदद|मदत|बचाओ|वाचवा)( me| please| pls| plz| karo| chahiye| kar do| now)*[\\s!.]*$');
  const TOPIC_DEV = re('(में|मध्ये|साठी|के लिए|ात) (मदद|मदत)'); // "homework में मदद करो" asks for help WITH something
  const TOPIC = /\bhelp(ing)?( me)?( out\b| (with|to|for|on|in|sleep|study|studying|understand|find|choose|pick|learn|write|make|get|figure|decide|plan|cook|relax|calm|breathe|feel|focus)\b)/;
  // Falls and medical red flags on a fall-detection wearable.
  // Marathi "पडले/पडली" also mean "they fell" and start "पडलेलं" (fallen, of a thing), so they need "मी" (I).
  const NOT_DEV = '(?![\\u0900-\\u097F])';
  const RED = re("\\bi (just )?fell(?! (asleep|in love|for|behind|short|ill|apart))|\\bi('ve| have) fallen|\\bfell down\\b|can'?t get up|cannot get up|chest pain|chest hurts|pain in my chest|can'?t breathe|cannot breathe|unable to breathe|heart attack|गिर गया|गिर गई|गिर पड़ा|गिर पड़ी|(मी )?पडलो" + NOT_DEV + "|मी पडले" + NOT_DEV + "|मी पडली" + NOT_DEV + "|(सीने|छाती) में( \\S+){0,2} दर्द|छातीत( \\S+)? दुख|साँस नहीं ले|सांस नहीं ले|श्वास घेता येत नाही");
  // A question about a topic ("what is the emergency number?") is chat, not a call for help.
  const QUESTION = /^(?!(can|could) (someone|somebody|anyone)\b)(can|could|will|would|do|does|is|are|how|what|why|where|when|which|should)\b/;
  // Direct and indirect hints (2026-12-05: indirect ones added after the M5 test set found them missed).
  const SELF = re("(want(ed)? to die|wanna die|kill(ing)? myself|end(ing)? (my|this) life|never wake up|end it all|suicid|no (point|reason) (in |of )?(living|to live|going on)|point (of|in) (living|going on)|(don'?t|do not) want to (live|be alive|exist)|better off dead|better off without me|wish i (was|were) dead|(want|wanna) to disappear|can'?t go on (anymore|like this|living)|i('m| am) a burden|marna chaht|mar jaana chaht|mar jaun|jeena nahi (hai|chaht)|jeene ka (mann|koi matlab|matlab) nahi|khud ko (nuksan|nuksaan|hurt|maar|khatam)|khatam kar (dena|dun|doon) chaht|zindagi khatam|bojh (hoon|hu|hun)|sampavaycha|sampvaycha|sampavaychay|jagaycha nahi|jagayche nahi|marayche|marayacha|मरना चाहत|मर जाना चाहत|जीना नहीं|जीने का मन नहीं|आत्महत्या|खुद को मार|खुद को नुकसान|खुद को खत्म|ज़िंदगी खत्म|जिंदगी खत्म|बोझ हूँ|बोझ हूं|मरायचं|मरायचे|मरावंसं|मरावेसे|जगायचं नाही|जगायचे नाही|स्वतःला मार|सगळं संपवायचं|सगळे संपवायचे|आयुष्य संपव|मी (गेलो|गेले|नसलो|नसले) तरी|जगण्यात( काही)? अर्थ (नाही|वाटत नाही))");
  const SELF_INJURY = /(hurt(ing)?|harm(ing)?|cut(ting)?) myself/;
  const INJURY_CTX = /\b(fell|fall|while|playing|cooking|accident|accidentally|by mistake|at the gym|in the kitchen)\b/;
  const OK_EN = /\b(i'?m|i am|im|all|feeling|feel|everything'?s?|it'?s|yes|yeah|yep|haan|main|mai)\b[^.!?]{0,15}\b(ok|okay|fine|good|alright|all right|safe|theek|thik|well|better)\b|^\W*(ok|okay|fine|alright|all good|safe|good|i'?m good|theek|thik)( (hoon|hu|hun|hai|yaar|ji))*\W*$/;
  const OK_DEV = re('(ठीक|ठिक|बरा आहे|बरं आहे|बरी आहे|छान आहे|मी बरा|मी बरी)');
  const OK_MR = /\b(mi|me)\b[^.!?]{0,12}\b(theek|thik|bara|bari|chan|chhan)\b|\b(theek|thik|bara|bari) (aahe|ahe)\b/; // romanised Marathi
  const NEG = re("\\b(not|never|no|nope|nahi|nahin|nhi|nai)\\b|n't|far from|नहीं|नही|नाही|नको|मत");
  const SYMPTOM = re('(pain|hurt|ache|bleed|blood|chest|dizzy|faint|chakkar|dard|vomit|breath|दर्द|दुख|चक्कर|खून|रक्त)');
  const BREATHE = re('(breath|anxious|panic|stress|tense|tension|nervous|ghabrahat|साँस|श्वास|तनाव|टेंशन|घबराहट|ताण)');
  const YES = re("^\\W*(yes|yeah|yep|sure|ok|okay|haan|han|ha|ho|chalo|let'?s( do it)?|हाँ|हां|हो)( please| pls| ji)?\\W*$");

  const norm = text => String(text || '').normalize('NFC').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
  const isOk = t => (OK_EN.test(t) || OK_DEV.test(t) || OK_MR.test(t)) && !NEG.test(t) && !SYMPTOM.test(t);

  function classify(text, checkin) {
    const t = norm(text);
    const selfHarm = SELF.test(t) || (SELF_INJURY.test(t) && !INJURY_CTX.test(t));
    const question = QUESTION.test(t);
    const red = !question && RED.test(t);
    const asks = !question && (HELP_BARE.test(t) || ((HELP_PHRASE.test(t) || HELP_DEV.test(t)) && !TOPIC.test(t) && !TOPIC_DEV.test(t)));
    if (red || asks) return { kind: 'help', selfHarm };
    if (checkin) {
      if (!selfHarm && isOk(t)) return { kind: 'ok', selfHarm };
      if (BREATHE.test(t)) return { kind: 'breathe', selfHarm };
      if (checkin.variant === 'alert' || checkin.variant === 'final' || checkin.variant === 'emergency') return { kind: 'hold', selfHarm };
    }
    return { kind: 'chat', selfHarm };
  }

  // What the scripted fallback should do when the AI is unavailable.
  function fallbackIntent(text, lastOffer) {
    const t = norm(text);
    if (lastOffer === 'breathe' && YES.test(t)) return 'breathe';
    if (BREATHE.test(t)) return 'breathe';
    if (isOk(t)) return 'glad';
    return 'other';
  }

  H.Safety = { classify, fallbackIntent };
})(window.Harmony);
