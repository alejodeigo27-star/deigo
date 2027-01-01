package bo.villadelnorte.encomiendas

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

internal data class VillaSession(val accessToken: String, val userId: String)
internal data class VillaProfile(val id: String, val fullName: String, val role: String)

/** Minimal Supabase Auth + PostgREST client. Uses only the publishable (client) key. */
internal class SupabaseApi(
    private val projectUrl: String,
    private val publishableKey: String,
) {
    fun isConfigured(): Boolean = projectUrl.startsWith("https://") && publishableKey.isNotBlank()

    fun signIn(email: String, password: String): Pair<VillaSession, VillaProfile> {
        val payload = JSONObject().put("email", email).put("password", password)
        val auth = request("/auth/v1/token?grant_type=password", "POST", body = payload)
        val token = auth.optString("access_token")
        val userId = auth.optJSONObject("user")?.optString("id").orEmpty()
        if (token.isBlank() || userId.isBlank()) throw IOException("Supabase no devolvió una sesión válida.")
        val session = VillaSession(token, userId)
        val encodedId = URLEncoder.encode(userId, Charsets.UTF_8.name())
        val profileRows = requestArray("/rest/v1/profiles?id=eq.$encodedId&select=id,full_name,role", session.accessToken)
        if (profileRows.length() == 0) throw IOException("La cuenta ingresó, pero no tiene un perfil de Villa del Norte. Revisa la tabla profiles.")
        val row = profileRows.getJSONObject(0)
        return session to VillaProfile(
            id = row.optString("id", userId),
            fullName = row.optString("full_name").ifBlank { email.substringBefore('@') },
            role = row.optString("role", "operator"),
        )
    }

    private fun requestArray(path: String, bearer: String): JSONArray {
        val connection = open(path, "GET", bearer)
        return readResponse(connection) as? JSONArray ?: throw IOException("Respuesta inesperada de Supabase.")
    }

    private fun request(path: String, method: String, body: JSONObject? = null): JSONObject {
        val connection = open(path, method, null)
        if (body != null) {
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
        }
        return readResponse(connection) as? JSONObject ?: throw IOException("Respuesta inesperada de Supabase.")
    }

    private fun open(path: String, method: String, bearer: String?): HttpURLConnection {
        val base = projectUrl.trimEnd('/')
        val connection = URL(base + path).openConnection() as HttpURLConnection
        connection.requestMethod = method
        connection.connectTimeout = 15_000
        connection.readTimeout = 20_000
        connection.setRequestProperty("apikey", publishableKey)
        connection.setRequestProperty("Accept", "application/json")
        if (bearer != null) connection.setRequestProperty("Authorization", "Bearer $bearer")
        return connection
    }

    private fun readResponse(connection: HttpURLConnection): Any {
        try {
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val responseText = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (status !in 200..299) {
                val message = try {
                    JSONObject(responseText).optString("msg").ifBlank {
                        JSONObject(responseText).optString("message").ifBlank {
                            JSONObject(responseText).optString("error_description").ifBlank { "HTTP $status" }
                        }
                    }
                } catch (_: Exception) { "HTTP $status" }
                throw IOException(safeError(message))
            }
            return when {
                responseText.trimStart().startsWith("[") -> JSONArray(responseText)
                responseText.isBlank() -> JSONObject()
                else -> JSONObject(responseText)
            }
        } finally {
            connection.disconnect()
        }
    }

    private fun safeError(message: String): String {
        val lower = message.lowercase()
        return when {
            "invalid login" in lower || "invalid_credentials" in lower -> "Correo o contraseña incorrectos."
            "email not confirmed" in lower -> "La cuenta todavía no está confirmada."
            "network" in lower || "unable to resolve" in lower -> "No se pudo conectar. Comprueba internet."
            else -> message.take(180)
        }
    }
}
