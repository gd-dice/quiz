# Hands Up: live classroom quiz

Create a quiz, show a QR code, wait until every student has pressed **I'm ready**, start the quiz on all phones at once, and watch the leaderboard on your screen. Students can use their own mobile data. The whole app is the single file `index.html`.

## Put it on GitHub

1. Create a repository on GitHub, for example `quiz`. Make it **Public**, because free accounts can only publish public repositories. It holds only the app, never your quizzes or student details.
2. Choose **Add file > Upload files**, drag in `index.html`, and press **Commit changes**.
3. Open **Settings > Pages**. Under **Branch**, choose `main` and press **Save**.
4. Wait a few minutes. Your address is `https://YOUR-USERNAME.github.io/quiz/`. The first publish can take up to 10 minutes.

## Use it in class

1. Open your address on your computer and press **Check connection**.
2. Create a quiz, or use the example, and press **Go live**.
3. Students scan the QR code, fill in their details and press **I'm ready**.
4. Press **Start quiz** when everyone is ready. Keep your page open until the end.
5. Press **Download results** before **Close quiz**, which clears them.

Refreshing your page or a student's page loses nothing, as long as it is the same browser on the same device.

## How students connect

Phones find your computer through three free public message services (EMQX, HiveMQ and Mosquitto), then connect to it directly over WebRTC. Mobile networks often block direct connections, and then the messages keep going through those services. No account is needed, and one working service is enough.

The services are run by other companies and come with no guarantee, so try a quiz on a couple of phones before relying on it for an important test.

## Privacy

- Quizzes, student details, answers and scores are saved only in the host's browser.
- Everything sent is encrypted between each phone and the host. The message services cannot read it.
- Correct answers are never sent to phones.
- Anyone with your address can host their own quiz there. They cannot see yours.

## Change the code

The readable code is in `src`. Run `npm install mqtt@5 qrcode-generator @fontsource-variable/rubik`, then `node build.js` to make a new `index.html`.
