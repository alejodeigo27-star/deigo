package bo.villadelnorte.encomiendas

import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {
    private val dark = Color.rgb(16, 16, 14)
    private val panel = Color.rgb(25, 25, 21)
    private val gold = Color.rgb(239, 199, 94)
    private val cream = Color.rgb(243, 242, 235)
    private val muted = Color.rgb(157, 155, 142)
    private val worker = Executors.newSingleThreadExecutor()
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var api: SupabaseApi
    private lateinit var root: LinearLayout
    private var currentSession: VillaSession? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = dark
        window.navigationBarColor = dark
        window.decorView.systemUiVisibility = 0
        api = SupabaseApi(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_PUBLISHABLE_KEY)
        showLogin()
    }

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }

    private fun baseScreen(): LinearLayout {
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(24), dp(22), dp(24))
            setBackgroundColor(dark)
        }
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            addView(root, ScrollView.LayoutParams(-1, -1))
        }
        setContentView(scroll)
        return root
    }

    private fun showLogin(message: String? = null) {
        val screen = baseScreen()
        val topSpace = View(this)
        screen.addView(topSpace, LinearLayout.LayoutParams(1, 0, 1f))
        val brand = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val emblem = TextView(this).apply {
            text = "VN"
            gravity = Gravity.CENTER
            setTextColor(gold)
            textSize = 15f
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            background = rounded(Color.rgb(48, 41, 24), gold, 13)
        }
        brand.addView(emblem, LinearLayout.LayoutParams(dp(48), dp(48)))
        val brandText = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(12), 0, 0, 0) }
        brandText.addView(label("VILLA DEL NORTE", 13f, cream, true, 1.2f))
        brandText.addView(label("CONTROL DE ENCOMIENDAS", 9f, muted, false, 1.5f))
        brand.addView(brandText)
        screen.addView(brand)

        val title = label("Bienvenido", 29f, cream, true)
        title.setPadding(0, dp(34), 0, dp(3))
        screen.addView(title)
        screen.addView(label("Ingresa con tu cuenta autorizada.", 13f, muted, false))

        val email = input("Correo electrónico", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS)
        val password = input("Contraseña", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val first = label("CORREO", 9f, gold, true, 1.3f).apply { setPadding(0, dp(25), 0, dp(6)) }
        screen.addView(first)
        screen.addView(email)
        screen.addView(label("CONTRASEÑA", 9f, gold, true, 1.3f).apply { setPadding(0, dp(16), 0, dp(6)) })
        screen.addView(password)

        val signIn = button("Iniciar sesión")
        val btnParams = LinearLayout.LayoutParams(-1, dp(50)).apply { topMargin = dp(20) }
        screen.addView(signIn, btnParams)
        val feedback = label(message.orEmpty(), 11f, Color.rgb(235, 148, 129), false).apply { setPadding(0, dp(10), 0, 0) }
        feedback.visibility = if (message == null) View.GONE else View.VISIBLE
        screen.addView(feedback)

        val info = card()
        info.addView(label(if (api.isConfigured()) "Conexión lista para probar" else "Falta configurar la conexión", 12f, cream, true))
        info.addView(label(
            if (api.isConfigured()) "Esta app usará tu proyecto privado de Villa del Norte."
            else "Añade SUPABASE_URL y SUPABASE_PUBLISHABLE_KEY en local.properties del proyecto Android.",
            10f, muted, false
        ).apply { setPadding(0, dp(5), 0, 0) })
        val infoParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(22) }
        screen.addView(info, infoParams)

        signIn.setOnClickListener {
            feedback.visibility = View.GONE
            val mail = email.text?.toString()?.trim().orEmpty()
            val pass = password.text?.toString().orEmpty()
            if (!api.isConfigured()) {
                feedback.text = "Primero configura la URL y la Publishable key del proyecto."
                feedback.visibility = View.VISIBLE
                return@setOnClickListener
            }
            if (mail.isBlank() || pass.isBlank()) {
                feedback.text = "Escribe tu correo y contraseña."
                feedback.visibility = View.VISIBLE
                return@setOnClickListener
            }
            signIn.isEnabled = false
            signIn.text = "Conectando…"
            worker.execute {
                try {
                    val (session, profile) = api.signIn(mail, pass)
                    currentSession = session
                    ui.post { showDashboard(profile) }
                } catch (error: Exception) {
                    ui.post {
                        feedback.text = error.message ?: "No se pudo iniciar sesión."
                        feedback.visibility = View.VISIBLE
                        signIn.isEnabled = true
                        signIn.text = "Iniciar sesión"
                    }
                }
            }
        }
        screen.addView(View(this), LinearLayout.LayoutParams(1, 0, 1f))
        screen.addView(label("ACCESO PRIVADO · VILLA DEL NORTE", 8f, muted, true, 1f).apply { gravity = Gravity.CENTER; setPadding(0, dp(22), 0, 0) })
    }

    private fun showDashboard(profile: VillaProfile) {
        val screen = baseScreen()
        screen.addView(label("VILLA DEL NORTE", 11f, gold, true, 1.5f))
        screen.addView(label("Conexión verificada", 25f, cream, true).apply { setPadding(0, dp(13), 0, dp(4)) })
        screen.addView(label("La app inició sesión y leyó el perfil protegido en Supabase.", 12f, muted, false))
        val detail = card()
        detail.addView(label("CUENTA ACTIVA", 9f, gold, true, 1f))
        detail.addView(label(profile.fullName, 18f, cream, true).apply { setPadding(0, dp(7), 0, dp(3)) })
        detail.addView(label("Rol: ${if (profile.role == "admin") "Administradora" else "Operador"}", 12f, muted, false))
        screen.addView(detail, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(24) })
        screen.addView(label("SIGUIENTE ETAPA", 9f, gold, true, 1.3f).apply { setPadding(0, dp(27), 0, dp(7)) })
        val note = card()
        note.addView(label("Registros y fotos", 13f, cream, true))
        note.addView(label("La conexión está preparada. En la siguiente etapa se añadirá el registro de encomiendas, la carga privada de fotos y los PDF de salida.", 11f, muted, false).apply { setPadding(0, dp(6), 0, 0) })
        screen.addView(note)
        val signOut = outlineButton("Cerrar sesión")
        screen.addView(signOut, LinearLayout.LayoutParams(-1, dp(46)).apply { topMargin = dp(18) })
        signOut.setOnClickListener { currentSession = null; showLogin() }
    }

    private fun input(hintText: String, type: Int): EditText = EditText(this).apply {
        hint = hintText
        inputType = type
        textSize = 14f
        setTextColor(cream)
        setHintTextColor(Color.rgb(112, 111, 101))
        setPadding(dp(13), 0, dp(13), 0)
        background = rounded(Color.rgb(20, 20, 17), Color.rgb(59, 58, 49), 11)
        minimumHeight = dp(48)
        importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_YES
    }

    private fun label(text: String, size: Float, color: Int, bold: Boolean, spacing: Float = 0f) = TextView(this).apply {
        this.text = text
        textSize = size
        setTextColor(color)
        if (bold) typeface = Typeface.create("sans-serif", Typeface.BOLD)
        letterSpacing = spacing / 16f
    }

    private fun card() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(15), dp(14), dp(15), dp(14))
        background = rounded(panel, Color.rgb(51, 50, 42), 13)
    }

    private fun button(textValue: String) = Button(this).apply {
        text = textValue
        isAllCaps = false
        textSize = 14f
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
        setTextColor(Color.rgb(34, 27, 13))
        background = rounded(gold, gold, 11)
        stateListAnimator = null
    }

    private fun outlineButton(textValue: String) = Button(this).apply {
        text = textValue
        isAllCaps = false
        textSize = 13f
        setTextColor(gold)
        background = rounded(Color.TRANSPARENT, Color.rgb(91, 78, 43), 10)
        stateListAnimator = null
    }

    private fun rounded(color: Int, strokeColor: Int, radiusDp: Int): GradientDrawable = GradientDrawable().apply {
        setColor(color)
        setStroke(dp(1), strokeColor)
        cornerRadius = dp(radiusDp).toFloat()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
