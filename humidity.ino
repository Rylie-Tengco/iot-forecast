#include "DHT.h"
#include "WiFiS3.h"

// DHT Sensor Settings
#define DHTPIN 6
#define DHTTYPE DHT11

// LED and Piezo Settings
#define LED_PIN 13
#define PIEZO_PIN 8
#define TEMP_THRESHOLD 28.0

// WiFi Credentials
char ssid[] = "Test24";
char pass[] = "test12345";

// Server Settings for Next.js API
char server[] = "test.echosphere.cfd";  // e.g. your-app.vercel.app
int port = 443;                             // 443 for HTTPS, 3000 for local HTTP
char apiPath[] = "/api/readings";
char ingestToken[] = "tcgtrio123";  // Optional: set same value as ARDUINO_INGEST_TOKEN
char deviceId[] = "uno-r4-01";
bool useHttps = true;

DHT dht(DHTPIN, DHTTYPE);
WiFiClient httpClient;
WiFiSSLClient httpsClient;
const unsigned long WIFI_CONNECT_TIMEOUT_MS = 20000;

const char* wifiStatusToString(int status) {
  switch (status) {
    case WL_IDLE_STATUS:
      return "WL_IDLE_STATUS";
    case WL_NO_MODULE:
      return "WL_NO_MODULE";
    case WL_SCAN_COMPLETED:
      return "WL_SCAN_COMPLETED";
    case WL_CONNECTED:
      return "WL_CONNECTED";
    case WL_CONNECT_FAILED:
      return "WL_CONNECT_FAILED";
    case WL_CONNECTION_LOST:
      return "WL_CONNECTION_LOST";
    case WL_DISCONNECTED:
      return "WL_DISCONNECTED";
    case WL_AP_LISTENING:
      return "WL_AP_LISTENING";
    case WL_AP_CONNECTED:
      return "WL_AP_CONNECTED";
    case WL_AP_FAILED:
      return "WL_AP_FAILED";
    case WL_NO_SSID_AVAIL:
      return "WL_NO_SSID_AVAIL";
    default:
      return "WL_UNKNOWN_STATUS";
  }
}

bool connectToWifiWithTimeout(unsigned long timeoutMs) {
  Serial.print("Connecting to WiFi: ");
  Serial.println(ssid);

  WiFi.begin(ssid, pass);
  unsigned long start = millis();

  while (millis() - start < timeoutMs) {
    int status = WiFi.status();
    if (status == WL_CONNECTED) {
      Serial.println("Connected to WiFi");
      Serial.print("IP Address: ");
      Serial.println(WiFi.localIP());
      return true;
    }

    Serial.print("status=");
    Serial.print(status);
    Serial.print(" (");
    Serial.print(wifiStatusToString(status));
    Serial.println(")");
    delay(1000);
  }

  Serial.println("WiFi connect timeout.");
  return false;
}

void setup() {
  Serial.begin(9600);
  dht.begin();
  delay(1200);

  Serial.println("=== IOT-FORECAST BUILD 2026-03-17 ===");
  Serial.print("Configured server: ");
  Serial.print(server);
  Serial.print(":");
  Serial.println(port);
  Serial.print("Configured path: ");
  Serial.println(apiPath);
  Serial.print("HTTPS enabled: ");
  Serial.println(useHttps ? "true" : "false");

  // Setup output pins
  pinMode(LED_PIN, OUTPUT);
  pinMode(PIEZO_PIN, OUTPUT);

  // Startup test: blink LED and beep once to confirm wiring
  digitalWrite(LED_PIN, HIGH);
  tone(PIEZO_PIN, 1000, 300);
  delay(300);
  digitalWrite(LED_PIN, LOW);

  delay(2000);

  if (WiFi.status() == WL_NO_MODULE) {
    Serial.println("WiFi module not detected. Halting.");
    while (true) {
      delay(1000);
    }
  }

  // Reset WiFi state before first connection attempt.
  WiFi.disconnect();
  delay(1000);

  connectToWifiWithTimeout(WIFI_CONNECT_TIMEOUT_MS);
}

void triggerAlert() {
  // Blink LED and beep Piezo 3 times as alert
  for (int i = 0; i < 3; i++) {
    digitalWrite(LED_PIN, HIGH);
    tone(PIEZO_PIN, 2000, 200);
    delay(200);
    digitalWrite(LED_PIN, LOW);
    noTone(PIEZO_PIN);
    delay(150);
  }
}

void loop() {
  delay(5000);  // Read sensor every 5 seconds

  int wifiStatus = WiFi.status();
  if (wifiStatus != WL_CONNECTED) {
    Serial.print("WiFi disconnected. status=");
    Serial.print(wifiStatus);
    Serial.print(" (");
    Serial.print(wifiStatusToString(wifiStatus));
    Serial.println(")");
    Serial.println("Reconnecting...");

    WiFi.disconnect();
    delay(1000);
    if (!connectToWifiWithTimeout(WIFI_CONNECT_TIMEOUT_MS)) {
      Serial.println("Skip this cycle: WiFi still not connected.");
      return;
    }
  }

  // Read temperature and humidity
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  // Check if reads failed
  if (isnan(humidity) || isnan(temperature)) {
    Serial.println("Failed to read from DHT Sensor");
    return;
  }

  // Display sensor readings
  Serial.print("Temp: ");
  Serial.print(temperature);
  Serial.print("C | Humidity: ");
  Serial.print(humidity);
  Serial.println("%");

  // Check temperature threshold and trigger alert
  if (temperature > TEMP_THRESHOLD) {
    Serial.print("HIGH TEMP ALERT! ");
    Serial.print(temperature);
    Serial.print("C exceeds threshold of ");
    Serial.print(TEMP_THRESHOLD);
    Serial.println("C");
    triggerAlert();
  } else {
    // Make sure LED and Piezo are off when temp is normal
    digitalWrite(LED_PIN, LOW);
    noTone(PIEZO_PIN);
  }

  // Connect to server and send data
  Serial.print("Connecting to ");
  Serial.print(server);
  Serial.print(":");
  Serial.println(port);

  Client* client = useHttps ? (Client*)&httpsClient : (Client*)&httpClient;
  if (client->connect(server, port)) {
    Serial.println("Connected to server - Sending POST request...");

    // Prepare JSON payload expected by /api/readings
    String postData = "{";
    postData += "\"humidity\":" + String(humidity, 1) + ",";
    postData += "\"temperatureC\":" + String(temperature, 1) + ",";
    postData += "\"source\":\"arduino-uno-r4\",";
    postData += "\"deviceId\":\"" + String(deviceId) + "\"";
    postData += "}";

    // Send HTTP POST request
    client->println("POST " + String(apiPath) + " HTTP/1.1");
    client->println("Host: " + String(server));
    client->println("Connection: close");
    client->println("Content-Type: application/json");
    if (strlen(ingestToken) > 0) {
      client->println("x-ingest-token: " + String(ingestToken));
    }
    client->print("Content-Length: ");
    client->println(postData.length());
    client->println();
    client->println(postData);

    // Read response (clean summary: status line + JSON body only)
    String rawResponse = "";
    unsigned long start = millis();
    while (millis() - start < 5000) {
      while (client->available()) {
        char c = (char)client->read();
        rawResponse += c;
        start = millis();
      }
      if (!client->connected()) {
        break;
      }
      delay(10);
    }

    client->stop();
    int statusLineStart = rawResponse.indexOf("HTTP/");
    int statusLineEnd = rawResponse.indexOf('\n', statusLineStart);
    if (statusLineStart >= 0 && statusLineEnd > statusLineStart) {
      String statusLine = rawResponse.substring(statusLineStart, statusLineEnd);
      statusLine.trim();
      Serial.print("Server status: ");
      Serial.println(statusLine);
    } else {
      Serial.println("Server status: unavailable");
    }

    int jsonStart = rawResponse.indexOf('{');
    int jsonEnd = rawResponse.lastIndexOf('}');
    if (jsonStart >= 0 && jsonEnd >= jsonStart) {
      String responseBody = rawResponse.substring(jsonStart, jsonEnd + 1);
      responseBody.trim();
      Serial.print("Server body: ");
      Serial.println(responseBody);
    } else {
      Serial.println("Server body: none");
    }

    Serial.println("POST complete.\n");
  } else {
    Serial.println("Failed to connect to server\n");
  }
}
