# Sign-in pages in the app's dark theme (web/src/app/globals.css). Cognito keeps
# its own values for every setting not listed here; the font cannot be changed.

locals {
  dark = {
    background = "0b0b0cff"
    card       = "141415ff"
    border     = "2a2a2cff"
    input      = "3a3a3cff"
    text       = "edededff"
    muted      = "9b9b9bff"
    primary    = "f2f2f2ff"
    onPrimary  = "141414ff"
    hover      = "d4d4d4ff"
    accent     = "ff4d61ff"
  }
  primary_button = { backgroundColor = local.dark.primary, textColor = local.dark.onPrimary }
  hover_button   = { backgroundColor = local.dark.hover, textColor = local.dark.onPrimary }
  outline_button = { backgroundColor = local.dark.card, borderColor = local.dark.input, textColor = local.dark.text }

  login_settings = {
    categories = { global = { colorSchemeMode = "DARK" } }
    components = {
      pageBackground = { image = { enabled = false }, darkMode = { color = local.dark.background } }
      form = {
        logo     = { enabled = true }
        darkMode = { backgroundColor = local.dark.card, borderColor = local.dark.border }
      }
      pageText = {
        darkMode = {
          headingColor     = local.dark.text
          bodyColor        = local.dark.muted
          descriptionColor = local.dark.muted
        }
      }
      primaryButton = {
        darkMode = { defaults = local.primary_button, hover = local.hover_button, active = local.hover_button }
      }
      secondaryButton = {
        darkMode = { defaults = local.outline_button, hover = local.outline_button, active = local.outline_button }
      }
    }
    componentClasses = {
      input = {
        darkMode = {
          defaults         = { backgroundColor = local.dark.background, borderColor = local.dark.input }
          placeholderColor = local.dark.muted
        }
      }
      inputLabel       = { darkMode = { textColor = local.dark.text } }
      inputDescription = { darkMode = { textColor = local.dark.muted } }
      divider          = { darkMode = { borderColor = local.dark.border } }
      focusState       = { darkMode = { borderColor = local.dark.accent } }
      link = {
        darkMode = { defaults = { textColor = local.dark.text }, hover = { textColor = local.dark.accent } }
      }
    }
  }
}

resource "aws_cognito_managed_login_branding" "web" {
  user_pool_id = aws_cognito_user_pool.this.id
  client_id    = aws_cognito_user_pool_client.web.id
  settings     = jsonencode(local.login_settings)

  asset {
    category   = "FORM_LOGO"
    color_mode = "DARK"
    extension  = "SVG"
    bytes      = filebase64("${path.module}/logo.svg")
  }
}
