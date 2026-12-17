# Blocks login for Spree admin users (web form and OAuth token endpoint) unless
# DISABLE_ADMIN_LOGIN=false. Defaults to true so deployed labs expose no admin account.
module DisableAdminLogin
  def valid_for_authentication?(&block)
    return false if ENV.fetch('DISABLE_ADMIN_LOGIN', 'true') == 'true' && spree_admin?

    super
  end
end

Rails.application.config.to_prepare do
  Spree.user_class.prepend(DisableAdminLogin) unless Spree.user_class.ancestors.include?(DisableAdminLogin)
end
