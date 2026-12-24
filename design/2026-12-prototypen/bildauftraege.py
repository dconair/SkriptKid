import json
ST="Realistic charcoal and graphite concept drawing for a film storyboard, soft smudged tonal shading, realistic faces and proportions, believable lens perspective, atmospheric light, drawn by a film concept artist. Monochrome. Full bleed: the drawing fills the picture to every edge, no white paper edge, no border. Not a comic, no ink outlines, no text."
D={'o':"thin man of 74, short white hair, long dark coat over striped pyjamas",'j':"woman of 28, slim, dark hair in a bun, headset around her neck, light hooded sweater",'t':"man of 45, broad shoulders, short black full beard, tired eyes, dark bus driver jacket"}
N={'o':'OSKAR','j':'JUNA','t':'TAREK'}
F={'o':'nf-o.png','j':'nf-j.png','t':'nf-t.png'}
def c(keys,refs=True):
    if not keys: return " No people."
    s="; ".join(f"{N[k]}: {D[k]}"+(f" (the person in image {i+1}: keep face, hair and clothes)" if refs else "") for i,k in enumerate(keys))
    return f" Characters: {s}. "+("This is the only person in the whole picture." if len(keys)==1 else "These two are the only people in the whole picture.")
jobs=[{"name":F[k],"w":448,"h":448,"seed":5+i,"prompt":ST+f" Character reference: one person from the knees up, facing the viewer, neutral expression, plain light grey background. {N[k]}: {D[k]}."} for i,k in enumerate('ojt')]
S=[
('1a','o',0,1024,31,"Extreme wide shot, eye level, night, strong wind. A small concrete bus shelter stands far away on the crest of a sea dike under one single street lamp, slightly right of the center. A tiny figure, OSKAR, sits on the bench inside its pool of light. Dark sea and a huge empty night sky, an empty road runs through the foreground."),
('2a','j',1,1024,32,"Wide shot, slightly high angle, night. A dark control room, a half circle of many surveillance monitors showing grey empty streets. JUNA sits alone in the center in an office chair and folds a small paper boat. Cool light from the screens."),
('2c','j',1,1024,33,"Close-up of face and shoulders, eye level, night. JUNA speaks into a radio handset held near her mouth and looks past the camera, worried but gentle. Blurred monitors glow behind her."),
('3a','t',1,1408,34,"Very wide panoramic interior of an empty city bus at night, seen from the side aisle. On the left rows of empty seats and dark windows, on the far right TAREK sits at the steering wheel, lit by the dashboard."),
('4b','ot',1,1024,35,"Medium wide shot, two people, eye level, night. A city bus has stopped at a bus shelter on a sea dike, its front door is open, light falls out of it. OSKAR stands outside on the left holding two steaming cups. TAREK sits on the right behind the steering wheel inside the bus and looks at him in surprise."),
('1b','o',1,1024,36,"Medium shot, eye level, night. OSKAR sits on the bench of a concrete bus shelter on a sea dike under a street lamp, a steel thermos flask on his knees, looking at his wristwatch. The empty road and the dark sea behind him."),
('2b','j',1,1024,37,"Medium close shot from the side, night. JUNA on the left leans forward towards one large surveillance monitor on the right. The monitor shows a lonely bus shelter under a street lamp with a small seated figure."),
('4a','o',1,1408,38,"Very wide panoramic shot at night on a sea dike. On the far right the bright headlights of an approaching city bus cut through the dark. On the left OSKAR stands up in front of a concrete bus shelter under a street lamp, seen from the side, holding two cups."),
('4c','t',1,1024,39,"Close shot, eye level, night, inside a bus. TAREK sits at the large steering wheel and sets a steaming steel cup down on the dashboard beside it, a small tired smile. Dark windshield behind."),
('1c','',0,1024,40,"Detail shot, night. Two steel cups stand side by side on a concrete bench under lamp light. An old hand from the left pours tea from a steel thermos flask into the left cup, steam rises. Darkness behind. No face visible."),
('3b','',0,1024,41,"Detail shot, night. A man's hand turns an old rotary switch on the dashboard of a bus, the switch glows softly, the edge of a big steering wheel in the foreground. No face visible."),
('5a','ot',0,1024,42,"Extreme wide shot, early morning, low warm sunlight and long shadows, bright misty sky. A city bus stands at the end of a straight road on a green dike with its doors open. Two men sit side by side on the steps of the bus and drink tea. A flock of sheep walks past in the foreground."),
('6a','j',1,1024,43,"Medium close shot, daylight falls through blinds. JUNA sleeps with her head on her folded arms on a control room desk, on the left. A small folded paper boat stands next to her on the right. Behind it a monitor shows an empty bench in a bus shelter."),
]
for n,k,r,w,s,p in S: jobs.append({"name":f"n-{n}.png","w":w,"h":576,"seed":s,"refs":[F[x] for x in k] if r else [],"prompt":ST+" "+p+(c(k,bool(r)) if k else " Nobody else is visible.")})
json.dump(jobs,open('new.json','w'))
print(len(jobs))
