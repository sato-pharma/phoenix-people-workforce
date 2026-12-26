# Phoenix CRM: twelve photo, matching and voice tools, tried on the real data (26 Dec 2026)

The owner chose twelve free tools from the integrations list. Each was tried on production's own photos and records,
read only, before anything was built. What helped was built into Phoenix without a new server. What did not help is
written here with its figure, so nobody tries it again.

## Built

| Item | What Phoenix does now |
| --- | --- |
| 277 imgproxy | A list draws a light copy of each photo (640 px). Over 500 photos: 337 KB down to 17 KB at 480 px, 28 KB at 640 px. The photo itself opens on a tap. No image server: the app's own `sharp` makes each copy once (`server/small-photos.ts`). |
| 274 RF-DETR | "Go to the sign" in the full-screen photo on the company's Place checks. The detector does not know shop signs, and the sign reader has already stored the place of the signs on about 9,160 photos; drawn over 14 real photos, the boxes stood on their signs (`sign-spot.ts`). |
| 257 Splink | The duplicates page reads one name in two spellings as one (رؤف and رؤوف). See below. |

The older photos got their copies once, with `scripts/phoenix-crm-small-photos.ts`.

## Tried and not taken

| Item | The test | The result |
| --- | --- | --- |
| 257 Splink | 15,954 customers in use, one rep's list at a time | 18 pairs above 90%. One sure duplicate the page did not list, two maybes; most of the rest were two different people, many of them relatives in one clinic. The page learnt the spelling; the tool was not taken. |
| 262 LightGBM | 7,005 doctors: who is not visited in the next four weeks | Of the 300 most at risk it is right on 90%; sorting by the longest unvisited is right on 89%. |
| 269 OpenCLIP | 451 photos the owner had refused, 500 good ones, tested on reps it had not seen | It catches 73% of the photos of paper while flagging 3% of good signs. Papers are rare, so about four flags in five would be wrong. "No signboard": 22%. |
| 270 SunCalc | 250 photos taken after dark, 250 in daylight | Light does not tell them apart: signs are lit and halls are bright. The 24 brightest night photos were all honest. A flag would accuse. |
| 271 PaddleOCR | 50 signs the reader reads, 40 it cannot, then the 84 refused photos of customers still not validated | It named the customer on 22 of 50 and 3 of 40, and no stranger in 3,599 tries. On the 84 it named 6: three papers, another doctor's plate, a photo with no signboard and one short name, each already refused for that reason. |
| 273 EasyOCR | 30 of the photos the reader cannot read | 1 named, against PaddleOCR's 2 on the same photos, at 24 seconds a photo on this laptop. |
| 275 Kornia (photo matching) | The first 40 of the pairs the owner has answered "same place" or "different" | Two photos of one place rarely share enough: set so that it never joins two different places, it finds 2 of 21. |

## Not needed

- **264 Vosk (speech to text with no internet).** All 490 voice notes on file have their words. A note recorded with no
  signal is written out when it arrives. The Arabic model is a 318 MB download for each phone.
- **247 LiveKit (interviews inside Phoenix).** 82 Zoom interviews in 90 days, every meeting created without a failure.
  The free version needs an account of the company's own at LiveKit.
- **276 PhotoSwipe (pinch and zoom).** Phoenix has had it since `zoomable-photo.tsx`: pinch, wheel, double-tap, 8 times.
