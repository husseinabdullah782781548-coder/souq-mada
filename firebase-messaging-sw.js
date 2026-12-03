importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js",
              "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
firebase.initializeApp(JSON.parse(new URL(location).searchParams.get("cfg")));
firebase.messaging();
