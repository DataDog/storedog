import {
  useState,
  useEffect,
  createContext,
  useContext,
  ReactNode,
} from 'react'
import {
  createCart,
  getCart,
  emptyCart,
  deleteCart,
  addToCart,
  removeFromCart,
  updateQuantity,
  applyCouponCode,
} from '@lib/api/cart'
import { datadogRum } from '@datadog/browser-rum'
import userData from '@config/user_data.json'
import type { Cart } from '@customTypes/cart'

type CartProviderProps = {
  children: ReactNode
}

type CartContextType = {
  cart: Cart | null
  cartToken: string
  cartError: any
  cartUser: any
  setCart: (cart: Cart | {}) => void
  cartInit: () => Promise<string | null>
  cartEmpty: () => Promise<void>
  cartDelete: () => Promise<void>
  cartAdd: (variantId: string, quantity: number) => Promise<any>
  cartRemove: (lineItemId: string) => Promise<any>
  cartUpdate: (lineItemId: string, quantity: number) => Promise<any>
  applyDiscount: (couponCode: string) => Promise<any>
}

export const CartContext = createContext<CartContextType>({
  cart: null,
  cartToken: null,
  cartError: null,
  cartUser: null,
  setCart: () => {},
  cartInit: async () => null,
  cartEmpty: async () => {},
  cartDelete: async () => {},
  cartAdd: async () => {},
  cartRemove: async () => {},
  cartUpdate: async () => {},
  applyDiscount: async () => {},
})

// Fire the general "Cart Updated" custom RUM action after any successful cart
// mutation. This co-exists with the more specific "Product Added to Cart"
// action and carries the cart total plus per-item details.
function trackCartUpdated(cart: Cart | null) {
  if (!cart) {
    return
  }

  // The click that triggered the mutation snapshots global context before the
  // cart API responds, so this action is what carries the post-update total.
  datadogRum.addAction('Cart Updated', {
    cart: {
      total: cart.totalPrice,
      item_count: cart.lineItems?.length ?? 0,
      items: cart.lineItems?.map((item: any) => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        price: item.variant?.price,
      })),
    },
  })
}

export const CartProvider = ({ children }: CartProviderProps) => {
  const [cart, setCart] = useState<Cart | null>(null)
  const [cartToken, setCartToken] = useState<string | null>(null)
  const [cartError, setCartError] = useState<any>()
  const [cartUser, setCartUser] = useState<any>()

  useEffect(() => {
    cartInit()
  }, [])

  useEffect(() => {
    localStorage.setItem('cartToken', cartToken || '')
  }, [cartToken])

  useEffect(() => {
    // Read user from localStorage (created by _app.tsx)
    if (localStorage.getItem('rum_user')) {
      const user = JSON.parse(localStorage.getItem('rum_user') || '')
      setCartUser(user)
    }
  }, [])

  // init cart
  // Resolves to the token of the cart now in state, or null if there isn't one.
  const cartInit = async (): Promise<string | null> => {
    const storedToken = localStorage.getItem('cartToken')

    try {
      let cart =
        storedToken && storedToken !== 'undefined'
          ? await getCart({
              order_token: storedToken,
              include:
                'line_items,variants,variants.images,billing_address,shipping_address,user,payments,shipments,promotions',
            })
          : null

      if (!cart?.id) {
        localStorage.removeItem('cartToken')
        cart = await createCart({
          include:
            'line_items,variants,variants.images,billing_address,shipping_address,user,payments,shipments,promotions',
        })
      }

      // createCart returns the failed response rather than throwing, and that
      // must never land in state as if it were a cart.
      if (!cart?.id) {
        throw cart
      }

      localStorage.setItem('cartToken', cart.customerId)
      setCart(cart)
      setCartToken(cart.customerId)
      setCartError(null)
      return cart.customerId
    } catch (error) {
      console.log(error)
      setCartError(error)
      return null
    }
  }

  // empty cart
  const cartEmpty = async () => {
    try {
      // if (cartToken) {
      //   await emptyCart({ order_token: cartToken })
      // }
      setCart(null)
      setCartToken(null)
      setCartError(null)
    } catch (error) {
      console.log(error)
      setCartError(error)
    }
  }

  // delete cart
  const cartDelete = async () => {
    try {
      if (cartToken) {
        await deleteCart({ order_token: cartToken })
      }
      setCart(null)
      setCartToken(null)
      setCartError(null)
    } catch (error) {
      console.log(error)
      setCartError(error)
    }
  }

  // add to cart
  const cartAdd = async (variantId: string, quantity: number) => {
    try {
      // The cart is created on mount, but the first click can beat that
      // request, or the request can have failed.
      const orderToken = cartToken || (await cartInit())
      if (!orderToken) {
        throw new Error('Cart not found')
      }

      const cart = await addToCart({
        order_token: orderToken,
        variant_id: variantId,
        quantity,
        include:
          'line_items,variants,variants.images,billing_address,shipping_address,user,payments,shipments,promotions',
      })
      // addToCart returns the API's error body rather than throwing.
      if (!cart?.id) {
        throw new Error(cart?.error || 'Could not add the item to the cart')
      }

      setCart(cart)
      setCartError(null)
      trackCartUpdated(cart)
      return cart
    } catch (error) {
      console.log(error)
      setCartError(error)
      return { error }
    }
  }

  // remove from cart
  const cartRemove = async (lineItemId: string) => {
    try {
      if (cartToken) {
        const cart = await removeFromCart({
          order_token: cartToken,
          id: lineItemId,
          include:
            'line_items,variants,variants.images,billing_address,shipping_address,user,payments,shipments,promotions',
        })

        if (!cart?.id) {
          throw new Error(cart)
        }

        setCart(cart)
        setCartError(null)
        trackCartUpdated(cart)
      } else {
        setCartError('Cart not found')
      }
    } catch (error) {
      console.log(error)
      setCartError(error)
    }
  }

  // update quantity
  const cartUpdate = async (lineItemId: string, quantity: number) => {
    try {
      if (cartToken) {
        const cart = await updateQuantity({
          order_token: cartToken,
          line_item_id: lineItemId,
          quantity,
          include:
            'line_items,variants,variants.images,billing_address,shipping_address,user,payments,shipments,promotions',
        })
        setCart(cart)
        setCartError(null)
        trackCartUpdated(cart)
      } else {
        setCartError('Cart not found')
      }
    } catch (error) {
      console.log(error)
      setCartError(error)
    }
  }

  const applyDiscount = async (couponCode: string) => {
    try {
      if (cartToken) {
        const cart = await applyCouponCode({
          order_token: cartToken,
          couponCode,
          include:
            'line_items,variants,variants.images,billing_address,shipping_address,user,payments,shipments,promotions',
        })

        console.log('Discount Applied response', cart)
        if (!cart?.id) {
          throw new Error(cart)
        }
        setCart(cart)
        setCartError(null)
        trackCartUpdated(cart)
      } else {
        setCartError('Cart not found')
      }
    } catch (error) {
      console.log(error)
      setCartError(error)
    }
  }

  return (
    <CartContext.Provider
      value={{
        cart,
        cartToken,
        cartError,
        cartUser,
        setCart,
        cartInit,
        cartEmpty,
        cartDelete,
        cartAdd,
        cartRemove,
        cartUpdate,
        applyDiscount,
      }}
    >
      {children}
    </CartContext.Provider>
  )
}

export const useCart = () => useContext(CartContext)
