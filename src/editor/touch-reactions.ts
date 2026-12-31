/** Built-in playful touch reactions when tapping a character on the stage (works offline too). */
export const TOUCH_REACTIONS = {
  head: [
    { text: '（被轻柔地摸了摸头，白底红丝带的小帽微微晃了晃，脸颊泛起一抹红晕）诶嘿嘿，哥哥的手好暖和呀……再多摸一会儿嘛，好不好？', cues: [{ t: 0, expression: 'shy', motion: 'tilt', sweat: 'small' as const }, { t: 2.0, expression: 'smile', motion: 'flutter', sweat: 'off' as const }] },
    { text: '（七彩水晶翅膀开心地轻轻扑扇着，微微眯起红瞳凑近手心）唔姆，被哥哥摸头什么的，芙兰最喜欢啦！哥哥以后每天都要这样摸我哦？', cues: [{ t: 0, expression: 'smile', motion: 'flutter' }, { t: 2.2, expression: 'smug', motion: 'yura' }] },
    { text: '（害羞地晃了晃小脑袋，耳朵悄悄染上粉红）讨厌啦哥哥，突然摸人家头顶，帽子都要被你揉歪了啦……不过如果是哥哥的话，可以哦！', cues: [{ t: 0, expression: 'shy', motion: 'shake', sweat: 'small' as const }, { t: 2.4, expression: 'smile', motion: 'nodSmall', sweat: 'off' as const }] },
  ],
  face: [
    { text: '（被轻轻戳了戳脸颊，鼓起腮帮子气呼呼地盯着哥哥）呜哇！哥哥怎么突然戳人家脸呀，我又不是软绵绵的布丁……再戳的话芙兰就要咬回去了哦！', cues: [{ t: 0, expression: 'surprise', motion: 'tiltL' }, { t: 1.6, expression: 'pout', motion: 'lean' }] },
    { text: '（红瞳眨了眨，嘴角勾起一丝调皮的小恶魔弧度）哼哼，哥哥这么喜欢戳芙兰的脸，是不是想趁机和芙兰贴贴呀？被我猜中了吧！', cues: [{ t: 0, expression: 'smirk', motion: 'tilt' }, { t: 2.0, expression: 'smile', motion: 'flutter' }] },
  ],
  body: [
    { text: '（身后的七彩水晶翅膀轻轻一颤，微微倾身看向哥哥）怎么啦哥哥？拉芙兰的衣角是想让我陪你玩吗？只要是哥哥，芙兰随时都有空哦！', cues: [{ t: 0, expression: 'surprise', motion: 'flutter' }, { t: 1.8, expression: 'smile', motion: 'lean' }] },
    { text: '（轻快地晃了晃身子，红瞳亮晶晶的）嘻嘻，哥哥一直看着芙兰，是在想要聊什么好玩的事吗？快点说给我听嘛！', cues: [{ t: 0, expression: 'smile', motion: 'yura' }] },
  ],
};

export function getTouchReactions(modelId: string, charName: string) {
  if (modelId === 'flandre') return TOUCH_REACTIONS;
  const name = charName.trim() || modelId;
  return {
    head: [
      { text: `（微微仰起头，露出温和的笑意）嗯？突然摸头的话，${name}会有点不好意思呢。`, cues: [{ t: 0, expression: 'shy', motion: 'tilt' }, { t: 1.8, expression: 'smile', motion: 'nodSmall' }] },
      { text: `（轻轻晃了晃脑袋）感觉还不错哦，有${name}一直陪着你呢。`, cues: [{ t: 0, expression: 'smile', motion: 'yura' }] },
    ],
    face: [
      { text: `（眨了眨眼，略带惊讶地看过来）哎呀，怎么突然戳${name}的脸呀？`, cues: [{ t: 0, expression: 'surprise', motion: 'tiltL' }, { t: 1.5, expression: 'pout', motion: 'lean' }] },
      { text: `（轻轻笑了笑）你在跟我打招呼吗？想聊什么都可以告诉我哦。`, cues: [{ t: 0, expression: 'smirk', motion: 'tilt' }, { t: 1.8, expression: 'smile', motion: 'yura' }] },
    ],
    body: [
      { text: `（转过身看向你）怎么啦？有什么想和${name}说的事情吗？`, cues: [{ t: 0, expression: 'surprise', motion: 'tilt' }, { t: 1.6, expression: 'smile', motion: 'lean' }] },
      { text: `（轻轻挥了挥手，笑容明亮）我一直都在这里陪着你哦。`, cues: [{ t: 0, expression: 'smile', motion: 'yura' }] },
    ],
  };
}
